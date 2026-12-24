import {
	EmailInferenceCandidate,
	EmailInferenceResults,
} from "../../application/EmailGenerator";
import { logger } from "../../infrastructure";
import { KnownEmailPattern } from "../../patterns";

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
const MIN_SCORE = 0;
const DOMAIN_CONFIDENCE_EXPONENT = 2;
const PATTERN_CONFIDENCE_EXPONENT = 1.2;
const ASYMPTOTIC_SAMPLE_SIZE_FACTOR = 0.65;

export class InferredEmailConfidenceScorer {
	private readonly serviceName = "InferredEmailConfidenceScorer";

	constructor(private config: InferredEmailConfidenceScorerConfig) {
		const normalizedWeights = this.normalizeWeights(config.weights);
		const normalizedPassingScore = this.clampScore(config.passingScore);
		this.config = {
			...this.config,
			weights: normalizedWeights,
			passingScore: normalizedPassingScore,
		};
	}

	scoreSingleCandidate(
		candidate: EmailInferenceCandidate,
		topPatterns: Map<KnownEmailPattern, number>,
	): EmailInferenceResults {
		const startTime = Date.now();
		const childLogger = logger.child({
			serviceName: this.serviceName,
		});
		childLogger.info("Scoring Inferred Email Candidate");

		const domainContribution =
			this.calculateDomainContribution(candidate.domainConfidence) *
			this.config.weights.domainWeight;
		const calculateSMTPContribution =
			this.calculateSMTPContribution(
				candidate.catchAll,
				candidate.smtpVerificationResult,
			) * this.config.weights.smtpWeight;
		const patternFreqContribution =
			this.calculatePatternContribution(candidate.pattern, topPatterns) *
			this.config.weights.patternWeight;

		const score = this.clampScore(
			Math.ceil(
				domainContribution +
					calculateSMTPContribution +
					patternFreqContribution,
			),
		);

		let inferenceResult: EmailInferenceResults;
		if (score >= this.config.passingScore) {
			inferenceResult = {
				catchAll:
					candidate.catchAll === "conflicting" ? "unknown" : candidate.catchAll,
				confidence: score,
				success: true,
				pattern: candidate.pattern,
				inferredEmail: candidate.email,
			};
		} else {
			inferenceResult = {
				success: false,
				reason: `Inference failed to meet the passing score of ${this.config.passingScore}`,
			};
		}

		childLogger.info(
			{ durationMs: Date.now() - startTime },
			"Candidate scoring completed",
		);
		return inferenceResult;
	}

	private calculateDomainContribution(domainConfidence: number): number {
		const normalizedConfidence = this.clampScore(domainConfidence) / MAX_SCORE;
		return this.clampScore(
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

		return this.clampScore(dominance * evidenceStrength) * MAX_SCORE;
	}

	private calculateSMTPContribution(
		catchAllStatus: EmailInferenceCandidate["catchAll"],
		smtpVerificationResult: EmailInferenceCandidate["smtpVerificationResult"],
	) {
		if (smtpVerificationResult.status === "rejected") return 0;

		let score = 50;

		if (catchAllStatus === "not-catch-all") score += 50;
		else if (catchAllStatus !== "catch-all") score += 15;

		return this.clampScore(score);
	}

	private clampScore(score: number) {
		return Math.min(Math.max(score, MIN_SCORE), MAX_SCORE);
	}

	private normalizeWeights(weights: EmailScorerWeights): EmailScorerWeights {
		const total = Object.values(weights).reduce((acc, cur) => acc + cur, 0);
		if (total === 1) return weights;

		if (total !== 100)
			throw new Error(`Weights do not add to a total of ${MAX_SCORE}`);

		return Object.fromEntries(
			Object.entries(weights).map(([key, weight]) => [key, weight / 100]),
		) as unknown as EmailScorerWeights;
	}
}
