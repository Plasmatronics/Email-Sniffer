import { Logger } from "pino";
import { DomainResult } from "../../application";
import {
	DomainAndPatternAggregation,
	DomainResultAndPatternAggregator,
} from "../../email-inference";
import {
	CompanyWebsiteCollector,
	EmailEvidence,
	WebSearchCollector,
} from "../../evidence";
import { logger } from "../../infrastructure";

export interface DomainFinderConfig {
	numDomainsToReturn: number;
}

export interface DomainSearchResults extends DomainAndPatternAggregation {
	serpConducted: boolean;
}

export class DomainFinder {
	private readonly serviceName = "DomainFinder";

	constructor(
		private companyWebsiteEmailEvidenceCollector: CompanyWebsiteCollector,
		private domainResultAndPatternAggregator: DomainResultAndPatternAggregator,
		private webSearchEmailEvidenceCollector: WebSearchCollector,
		private domainFinderConfig: DomainFinderConfig,
	) {}

	async findDomains(companyUrl: string): Promise<DomainSearchResults> {
		const startTime = Date.now();
		const childLogger = logger.child({
			serviceName: this.serviceName,
			companyUrl: companyUrl,
		});
		childLogger.info({ companyUrl }, "Beginning domain search");

		try {
			try {
				const companyWebsiteEmailEvidence =
					await this.companyWebsiteEmailEvidenceCollector.collect({
						companyUrl: companyUrl,
					});
				return await this.completeDomainSearch(
					companyWebsiteEmailEvidence,
					false,
					childLogger,
					startTime,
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
				webSearchEmailEvidence,
				true,
				childLogger,
				startTime,
			);
		} catch (err: unknown) {
			throw new Error(`Failed to find domain information`, {
				cause: err,
			});
		}
	}

	private getRankedDomains(domains: DomainResult[]): DomainResult[] {
		return domains.toSorted((a, b) => {
			const domainConfidenceDiff = b.domainConfidence - a.domainConfidence;
			return domainConfidenceDiff ? domainConfidenceDiff : b.count - a.count;
		});
	}

	private async completeDomainSearch(
		evidence: EmailEvidence[],
		serpConducted: boolean,
		childLogger: Logger,
		startTime: number,
	): Promise<DomainSearchResults> {
		try {
			const { patternFreq, domainResults } =
				await this.domainResultAndPatternAggregator.aggregateEvidence(evidence);

			if (!domainResults.length)
				throw new Error("Unable to retrieve any domain results");

			const rankedCandidates = this.getRankedDomains(domainResults).slice(
				0,
				this.domainFinderConfig.numDomainsToReturn,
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
				domainResults: rankedCandidates,
				serpConducted,
			};
		} catch (err: unknown) {
			throw new Error(
				`Error while completing domain search: ${err instanceof Error ? err.message : "An unknown error ocurred"}`,
				{ cause: err },
			);
		}
	}
}
