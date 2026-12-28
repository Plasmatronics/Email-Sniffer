import { Logger } from "pino";
import {
	AggregatedDomainObservations,
	AggregatedResults,
	DomainAndPatternAggregator,
} from "../../email-inference";
import {
	CompanyWebsiteCollector,
	EmailEvidence,
	WebSearchCollector,
} from "../../evidence";
import { logger } from "../../infrastructure";
import { getRankedDomains } from "../../utils";
import { DomainResult } from "./DomainFinder.types";
import { MXRecordRetriever } from "../../verification";
import {
	DomainConfidenceScorer,
	VerificationResult,
} from "../DomainConfidenceScorer";

export interface DomainFinderConfig {
	numDomainsToReturn: number;
}

export interface DomainSearchResults extends AggregatedResults {
	serpConducted: boolean;
	remainingDomainResults: DomainResult[];
}

export class DomainFinder {
	private readonly serviceName = "DomainFinder";

	constructor(
		private companyWebsiteEmailEvidenceCollector: CompanyWebsiteCollector,
		private domainResultAndPatternAggregator: DomainAndPatternAggregator,
		private webSearchEmailEvidenceCollector: WebSearchCollector,
		private mxRecordRetriever: MXRecordRetriever,
		private domainConfidenceScorer: DomainConfidenceScorer,
		private config: DomainFinderConfig,
	) {}

	async findDomains(companyUrl: string): Promise<DomainSearchResults> {
		const startTime = Date.now();
		const childLogger = logger.child({
			serviceName: this.serviceName,
			companyUrl: companyUrl,
		});
		childLogger.info("Beginning domain search");

		try {
			const companyWebsiteEmailEvidence: EmailEvidence[] = [];

			try {
				companyWebsiteEmailEvidence.push(
					...(await this.companyWebsiteEmailEvidenceCollector.collect({
						companyUrl: companyUrl,
					})),
				);

				return await this.completeDomainSearch(
					companyWebsiteEmailEvidence,
					false,
					childLogger,
					startTime,
					companyUrl,
				);
			} catch (err: unknown) {
				childLogger.warn(
					{ err },
					`Failed to find domain through scraping of company site: ${err instanceof Error ? err.message : "Reason unknown"}`,
				);
			}

			childLogger.debug("Attempting SERP fallback");

			const webSearchEmailEvidence =
				await this.webSearchEmailEvidenceCollector.collect({
					companyUrl: companyUrl,
				});

			return await this.completeDomainSearch(
				[...webSearchEmailEvidence, ...companyWebsiteEmailEvidence],
				true,
				childLogger,
				startTime,
				companyUrl,
			);
		} catch (err: unknown) {
			throw new Error(`Failed to find domain information`, {
				cause: err,
			});
		}
	}

	private async completeDomainSearch(
		evidence: EmailEvidence[],
		serpConducted: boolean,
		childLogger: Logger,
		startTime: number,
		companyUrl: string,
	): Promise<DomainSearchResults> {
		try {
			const { patternFreq, domainObservations } =
				this.domainResultAndPatternAggregator.aggregateEvidence(
					evidence,
					companyUrl,
				);
			const totalDomainsSeen = this.getTotalDomainsSeen(domainObservations);

			const preScoreDomainResults = await this.enrichDomainsWithMx(
				domainObservations,
				childLogger,
			);

			let containsPassableDomain = false;
			const domainResults: DomainResult[] = preScoreDomainResults.map(
				(domainInfo) => {
					const { domainConfidence, verificationResult } =
						this.domainConfidenceScorer.scoreDomain(
							domainInfo.source,
							domainInfo.domain,
							companyUrl,
							domainInfo.count,
							totalDomainsSeen,
							!!domainInfo.mxRecords.length,
						);
					if (verificationResult === VerificationResult.Pass)
						containsPassableDomain = true;

					return {
						...domainInfo,
						domainConfidence,
						verificationResult,
					};
				},
			);

			if (!domainResults.length || !containsPassableDomain)
				throw new Error("Unable to retrieve any passing domain results");

			const rankedCandidates = getRankedDomains(domainResults);
			const topDomainResults = rankedCandidates.slice(
				0,
				this.config.numDomainsToReturn,
			);
			const remainingDomainResults = rankedCandidates.slice(
				this.config.numDomainsToReturn,
			);

			childLogger.info(
				{
					domainResults: rankedCandidates.length,
					patternsFound: patternFreq.size,
					durationMs: Date.now() - startTime,
				},
				"Domain Search Complete",
			);
			return {
				patternFreq,
				domainResults: topDomainResults,
				remainingDomainResults,
				serpConducted,
			};
		} catch (err: unknown) {
			throw new Error(
				`Error while completing domain search: ${err instanceof Error ? err.message : "An unknown error ocurred"}`,
				{ cause: err },
			);
		}
	}

	private getTotalDomainsSeen(
		domainObservations: Map<string, AggregatedDomainObservations>,
	): number {
		let numSeen = 0;
		for (const [_domain, observation] of domainObservations)
			numSeen += observation.count;

		return numSeen;
	}

	private async enrichDomainsWithMx(
		domainObservations: Map<string, AggregatedDomainObservations>,
		childLogger: Logger,
	): Promise<Omit<DomainResult, "domainConfidence" | "verificationResult">[]> {
		const startTime = Date.now();

		const preScoreDomainResults = await Promise.allSettled(
			domainObservations
				.entries()
				.map(
					async ([domain, observation]): Promise<
						Omit<DomainResult, "domainConfidence" | "verificationResult">
					> => {
						try {
							const mxRecords =
								await this.mxRecordRetriever.findMXRecords(domain);

							return {
								...observation,
								mxRecords,
								catchAll: "unknown",
							};
						} catch (err: unknown) {
							childLogger.warn(
								{ err, domain, durationMs: Date.now() - startTime },
								"Failed to enrich domain with MX records",
							);

							return { ...observation, catchAll: "unknown", mxRecords: [] };
						}
					},
				),
		);

		return preScoreDomainResults
			.filter((res) => res.status === "fulfilled")
			.map((res) => res.value);
	}
}
