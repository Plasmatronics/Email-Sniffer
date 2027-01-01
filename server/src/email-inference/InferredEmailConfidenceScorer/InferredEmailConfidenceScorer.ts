import {
	EmailInferenceCandidate,
	EmailInferenceResults,
	SuccessfulEmailInferenceResults,
} from "../../application/EmailGenerator";
import { logger } from "../../infrastructure";
import { KnownEmailPattern } from "../../patterns";
import { clampScore, normalizeWeights } from "../../utils";

export interface EmailScorerWeights {
	domainWeight: number;
	smtpWeight: number;
	patternWeight: number;
}

export interface InferredEmailConfidenceScorerConfig {
	passingScore: number;
	weights: EmailScorerWeights;
}

const MAX_SCORE = 100;
const DOMAIN_CONFIDENCE_EXPONENT = 2;
const PATTERN_CONFIDENCE_EXPONENT = 1.2;
const ASYMPTOTIC_SAMPLE_SIZE_FACTOR = 0.65;

export class InferredEmailConfidenceScorer {
	private readonly serviceName = "InferredEmailConfidenceScorer";

	constructor(private config: InferredEmailConfidenceScorerConfig) {
		const normalizedWeights = normalizeWeights(config.weights);
		const normalizedPassingScore = clampScore(config.passingScore);
		this.config = {
			...this.config,
			weights: normalizedWeights,
			passingScore: normalizedPassingScore,
		};
	}

	scoreSingleCandidate(
		candidate: EmailInferenceCandidate,
		topPatterns: Map<KnownEmailPattern, number>,
		config = this.config,
	): EmailInferenceResults {
		const startTime = Date.now();
		const childLogger = logger.child({
			serviceName: this.serviceName,
		});
		childLogger.info("Scoring Inferred Email Candidate");
		const { passingScore, weights } = config;
		const normalizedPassingScore = clampScore(passingScore);
		const { domainWeight, smtpWeight, patternWeight } =
			normalizeWeights(weights);

		const domainContribution =
			this.calculateDomainContribution(candidate.domainConfidence) *
			domainWeight;
		const calculateSMTPContribution =
			this.calculateSMTPContribution(
				candidate.catchAll,
				candidate.smtpVerificationResult,
			) * smtpWeight;
		const patternFreqContribution =
			this.calculatePatternContribution(candidate.pattern, topPatterns) *
			patternWeight;

		const score = clampScore(
			Math.ceil(
				domainContribution +
					calculateSMTPContribution +
					patternFreqContribution,
			),
		);

		const successfulCandidate: SuccessfulEmailInferenceResults = {
			catchAll:
				candidate.catchAll === "conflicting" ? "unknown" : candidate.catchAll,
			confidence: score,
			success: true,
			pattern: candidate.pattern,
			inferredEmail: candidate.email,
		};
		let inferenceResult: EmailInferenceResults;

		if (score >= normalizedPassingScore) {
			inferenceResult = successfulCandidate;
		} else {
			childLogger.debug(
				{
					...successfulCandidate,
					success: false,
				},
				"Candidate failed to recieve a strong enough score to return a successful email inference",
			);

			inferenceResult = {
				success: false,
				reason: `Inference failed to meet the passing score of ${normalizedPassingScore}`,
			};
		}

		childLogger.info(
			{ durationMs: Date.now() - startTime },
			"Candidate scoring completed",
		);
		return inferenceResult;
	}

	private calculateDomainContribution(domainConfidence: number): number {
		const normalizedConfidence = clampScore(domainConfidence) / MAX_SCORE;
		return clampScore(
			Math.pow(normalizedConfidence, DOMAIN_CONFIDENCE_EXPONENT) * MAX_SCORE,
		);
	}

	private calculatePatternContribution(
		pattern: KnownEmailPattern,
		patternMap: Map<KnownEmailPattern, number>,
	): number {
		const totalPatternCount = patternMap
			.values()
			.reduce((total, count) => total + count, 0);
		if (totalPatternCount <= 0) return 0;

		const patternCount = patternMap.get(pattern) ?? 0;
		const proportion = patternCount / totalPatternCount;

		const dominance = proportion ** PATTERN_CONFIDENCE_EXPONENT;
		const evidenceStrength =
			totalPatternCount / (totalPatternCount + ASYMPTOTIC_SAMPLE_SIZE_FACTOR);

		return clampScore(dominance * evidenceStrength) * MAX_SCORE;
	}

	private calculateSMTPContribution(
		catchAllStatus: EmailInferenceCandidate["catchAll"],
		smtpVerificationResult: EmailInferenceCandidate["smtpVerificationResult"],
	) {
		if (smtpVerificationResult.status === "rejected") return 0;

		let score = 50;

		if (catchAllStatus === "not-catch-all") score += 50;
		else if (catchAllStatus !== "catch-all") score += 15;

		return clampScore(score);
	}
}
