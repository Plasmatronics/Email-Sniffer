import {
	EmailInferenceRequest,
	EmailInferenceResults,
} from "../../application";
import { SMTPVerifier } from "../../verification";
import { generateEmailLocalPartMap, KnownEmailPattern } from "../emailPatterns";
import { logger } from "../../infrastructure";
import {
	AggregatedResults,
	DomainAndPatternAggregator,
	InferredEmailConfidenceScorer,
} from "../../email-inference";
import { DomainSearchResults } from "../../domain";
import { PatternFinderStrategy } from "../patternSearchStrategy.types";
import { WebSearchCollector } from "../../evidence";
import { Logger } from "pino";

export class WebPatternFinder implements PatternFinderStrategy {
	private readonly serviceName = "WebPatternFinder";

	constructor(
		private webSearchEvidenceCollector: WebSearchCollector,
		private domainResultAndPatternAggregator: DomainAndPatternAggregator,
		private smtpVerifier: SMTPVerifier,
		private inferredEmailConfidenceScorer: InferredEmailConfidenceScorer,
	) {}

	async findPatterns(
		domainSearchResults: DomainSearchResults,
		inferenceReq: EmailInferenceRequest,
	): Promise<EmailInferenceResults> {
		const startTime = Date.now();
		const childLogger = logger.child({
			serviceName: this.serviceName,
			inferenceReq,
		});
		childLogger.info("Beginning web search for patterns");

		try {
			const {
				patternMaps: domainFinderPatternMaps,
				domainResults: rankedDomains,
				serpConducted,
			} = domainSearchResults;

			if (serpConducted) {
				childLogger.debug("Serp previously conducted");

				const scoredCandidate = await this.scoreEvidence(
					rankedDomains,
					domainFinderPatternMaps,
					inferenceReq,
					childLogger,
					startTime,
				);
				return scoredCandidate;
			}

			const webSearchEmailEvidence =
				await this.webSearchEvidenceCollector.collect({
					companyUrl: inferenceReq.companyUrl,
					rankedDomains,
				});

			const { patternMaps: webSearchPatternMaps } =
				this.domainResultAndPatternAggregator.aggregateEvidence(
					webSearchEmailEvidence,
					inferenceReq.companyUrl,
				);

			const aggregatedPatternMaps =
				this.domainResultAndPatternAggregator.aggregatePatterns([
					webSearchPatternMaps,
					domainFinderPatternMaps,
				]);

			const scoredCandidate = await this.scoreEvidence(
				rankedDomains,
				aggregatedPatternMaps,
				inferenceReq,
				childLogger,
				startTime,
			);
			return scoredCandidate;
		} catch (err: unknown) {
			const reason = `Pattern Web Search Failed: ${err instanceof Error ? err.message : "An unknown error ocurred"}`;
			childLogger.warn({ err }, reason);

			return {
				success: false,
				reason,
			};
		}
	}

	private async scoreEvidence(
		domainResults: AggregatedResults["domainResults"],
		patternMaps: AggregatedResults["patternMaps"],
		inferenceReq: EmailInferenceRequest,
		logger: Logger,
		startTime: number,
	) {
		const topCatchAllDomainResult = domainResults.find(
			(rankedDomain) => rankedDomain.catchAll !== "not-catch-all",
		);
		if (!topCatchAllDomainResult)
			throw new Error("Could not retrieve domain result");

		const topCatchAllPatternMap = patternMaps.get(
			topCatchAllDomainResult.domain,
		)!;
		const pattern = this.getMostPopularPattern(topCatchAllPatternMap);
		if (!pattern) throw new Error("Could not retrieve a top pattern");

		const emailLocalPart = generateEmailLocalPartMap[pattern](
			inferenceReq.firstName,
			inferenceReq.lastName,
		);
		const inferredEmail =
			`${emailLocalPart}@${topCatchAllDomainResult.domain}`.toLowerCase();
		const scoredCandidate =
			this.inferredEmailConfidenceScorer.scoreSingleCandidate(
				{
					catchAll: topCatchAllDomainResult.catchAll,
					domainConfidence: topCatchAllDomainResult.domainConfidence,
					smtpVerificationResult: await this.smtpVerifier.verify(
						inferredEmail,
						topCatchAllDomainResult.mxRecords,
					),
					pattern,
					email: inferredEmail,
				},
				topCatchAllPatternMap,
			);

		if (!scoredCandidate.success)
			throw new Error("No suitable candidates found");

		logger.info(
			{
				confidence: scoredCandidate.confidence,
				durationMs: Date.now() - startTime,
			},
			"Acceptable candidate found",
		);

		return scoredCandidate;
	}

	private getMostPopularPattern(
		patternFreq: Map<KnownEmailPattern, number>,
	): KnownEmailPattern | undefined {
		let topPattern: KnownEmailPattern | undefined = undefined;
		for (const [pattern, count] of patternFreq) {
			const curTopCount = topPattern ? (patternFreq.get(topPattern) ?? 0) : 0;
			if (count > curTopCount) topPattern = pattern;
		}

		return topPattern;
	}
}
