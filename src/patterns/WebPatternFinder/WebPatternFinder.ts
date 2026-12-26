import {
	EmailInferenceRequest,
	EmailInferenceResults,
} from "../../application";
import { SMTPVerifier } from "../../verification";
import { generateEmailLocalPartMap, KnownEmailPattern } from "../emailPatterns";
import { logger } from "../../infrastructure";
import {
	DomainResultAndPatternAggregator,
	InferredEmailConfidenceScorer,
} from "../../email-inference";
import { DomainResult, DomainSearchResults } from "../../domain";
import { PatternFinderStrategy } from "../patternSearchStrategy.types";
import { WebSearchCollector } from "../../evidence";
import { getRankedDomains } from "../../utils";
import { Logger } from "pino";

export class WebPatternFinder implements PatternFinderStrategy {
	private readonly serviceName = "WebPatternFinder";

	constructor(
		private webSearchEvidenceCollector: WebSearchCollector,
		private domainResultAndPatternAggregator: DomainResultAndPatternAggregator,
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
				patternFreq,
				domainResults: rankedDomains,
				serpConducted,
			} = domainSearchResults;
			if (serpConducted) {
				console.log({ patternFreq, rankedDomains });
				childLogger.debug("Serp previously conducted");

				const scoredCandidate = await this.scoreEvidence(
					rankedDomains,
					patternFreq,
					inferenceReq,
					childLogger,
					startTime,
				);
				return scoredCandidate;
			}

			const webSearchEmailEvidence =
				await this.webSearchEvidenceCollector.collect({
					companyUrl: inferenceReq.companyUrl,
					topChoiceDomain: rankedDomains[0]?.domain,
				});
			const webSearchAggregation =
				await this.domainResultAndPatternAggregator.aggregateEvidence(
					webSearchEmailEvidence,
				);
			const combinedAggregation =
				this.domainResultAndPatternAggregator.aggregateResults([
					{ domainResults: rankedDomains, patternFreq },
					webSearchAggregation,
				]);

			const reRankedDomains = getRankedDomains(
				combinedAggregation.domainResults,
			);
			const updatedPatternFreq = combinedAggregation.patternFreq;

			const scoredCandidate = await this.scoreEvidence(
				reRankedDomains,
				updatedPatternFreq,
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
		domainResults: DomainResult[],
		patternMap: Map<KnownEmailPattern, number>,
		inferenceReq: EmailInferenceRequest,
		logger: Logger,
		startTime: number,
	) {
		const pattern = this.getMostPopularPattern(patternMap);
		const topCatchAllDomainResult = domainResults.find(
			(rankedDomain) => rankedDomain.catchAll !== "not-catch-all",
		);

		if (!pattern || !topCatchAllDomainResult)
			throw new Error("Could not retrieve top pattern or domain result");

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
				patternMap,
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
