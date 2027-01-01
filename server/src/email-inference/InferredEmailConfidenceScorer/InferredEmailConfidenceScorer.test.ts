import { afterEach, describe, expect, test, vi } from "vitest";
import type {
	EmailInferenceCandidate,
	SuccessfulEmailInferenceResults,
} from "../../application/EmailGenerator";
import { InferredEmailConfidenceScorer } from "./InferredEmailConfidenceScorer";
import {
	inferredEmailConfidenceScorerConfig,
	smtpInferredEmailConfidenceScorerConfig,
} from "../../config";
import { EmailPattern, KnownEmailPattern } from "../../patterns";

function createCandidate(
	values: Partial<EmailInferenceCandidate> = {},
): EmailInferenceCandidate {
	return {
		catchAll: "not-catch-all",
		domainConfidence: 100,
		email: "alice.smith@example.com",
		pattern: EmailPattern.FirstNameDotLastName,
		smtpVerificationResult: {
			status: "accepted",
			code: 250,
			message: "mailbox accepted",
		},
		...values,
	};
}

function scoreWith(
	config: typeof inferredEmailConfidenceScorerConfig,
	candidate: EmailInferenceCandidate,
	topPatterns: Map<KnownEmailPattern, number> = new Map([
		[EmailPattern.FirstNameDotLastName, 1],
	]),
	callConfig?: typeof inferredEmailConfidenceScorerConfig,
) {
	return new InferredEmailConfidenceScorer(config).scoreSingleCandidate(
		candidate,
		topPatterns,
		callConfig,
	);
}

describe("InferredEmailConfidenceScorer", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	test("rejects weights that do not total 1 or 100", () => {
		expect(
			() =>
				new InferredEmailConfidenceScorer({
					...inferredEmailConfidenceScorerConfig,
					weights: {
						domainWeight: 20,
						patternWeight: 20,
						smtpWeight: 20,
					},
				}),
		).toThrow("Weights do not add to a total of 100");
	});

	test.each([
		{ domainWeight: -1, patternWeight: 1, smtpWeight: 1 },
		{ domainWeight: -1, patternWeight: 50, smtpWeight: 51 },
		{ domainWeight: NaN, patternWeight: 0, smtpWeight: 1 },
		{ domainWeight: Infinity, patternWeight: 0, smtpWeight: 1 },
	])("rejects negative or non-finite weights: %j", (weights) => {
		expect(
			() =>
				new InferredEmailConfidenceScorer({
					...inferredEmailConfidenceScorerConfig,
					weights,
				}),
		).toThrow("Weights must be finite and nonnegative");
	});

	test("normalizes percentage weights before scoring", () => {
		const result = scoreWith(
			{
				passingScore: 0,
				weights: { domainWeight: 100, patternWeight: 0, smtpWeight: 0 },
			},
			createCandidate({ domainConfidence: 50 }),
		);

		expect(result).toMatchObject({ success: true, confidence: 25 });
	});

	test("rounds a fractional aggregate score up", () => {
		const result = scoreWith(
			{
				passingScore: 31,
				weights: { domainWeight: 1, patternWeight: 0, smtpWeight: 0 },
			},
			createCandidate({ domainConfidence: 55 }),
		);

		expect(result).toMatchObject({ success: true, confidence: 31 });
	});

	test.each([
		[-25, 0],
		[50, 25],
		[125, 100],
	])(
		"clamps domain confidence %s before applying its exponent",
		(input, expected) => {
			const result = scoreWith(
				{
					passingScore: 0,
					weights: { domainWeight: 1, patternWeight: 0, smtpWeight: 0 },
				},
				createCandidate({ domainConfidence: input }),
			);

			expect(result).toMatchObject({ success: true, confidence: expected });
		},
	);

	test.each([
		["rejected", 0],
		["retryable", 50],
		["error", 50],
		["unknown", 50],
		["accepted", 50],
	] as const)(
		"scores SMTP status %s as %s with catch-all status fixed at catch-all",
		(status, expected) => {
			const result = scoreWith(
				{
					passingScore: 0,
					weights: { domainWeight: 0, patternWeight: 0, smtpWeight: 1 },
				},
				createCandidate({
					catchAll: "catch-all",
					smtpVerificationResult: { status, message: "result" },
				}),
			);

			expect(result).toMatchObject({ success: true, confidence: expected });
		},
	);

	test.each(["not-catch-all", "unknown", "conflicting"] as const)(
		"returns zero SMTP contribution for a rejected mailbox with %s status",
		(catchAll) => {
			const result = scoreWith(
				{
					passingScore: 0,
					weights: { domainWeight: 0, patternWeight: 0, smtpWeight: 1 },
				},
				createCandidate({
					catchAll,
					smtpVerificationResult: {
						status: "rejected",
						code: 550,
						message: "Mailbox unavailable",
					},
				}),
			);

			expect(result).toMatchObject({ success: true, confidence: 0 });
		},
	);

	test.each([
		["not-catch-all", 100],
		["catch-all", 50],
		["unknown", 65],
		["conflicting", 65],
	] as const)(
		"applies the %s catch-all SMTP contribution",
		(catchAll, expected) => {
			const result = scoreWith(
				{
					passingScore: 0,
					weights: { domainWeight: 0, patternWeight: 0, smtpWeight: 1 },
				},
				createCandidate({ catchAll }),
			);

			expect(result).toMatchObject({ success: true, confidence: expected });
		},
	);

	test("returns zero pattern contribution when the frequency map is empty", () => {
		const result = scoreWith(
			{
				passingScore: 0,
				weights: { domainWeight: 0, patternWeight: 1, smtpWeight: 0 },
			},
			createCandidate(),
			new Map(),
		);

		expect(result).toMatchObject({ success: true, confidence: 0 });
	});

	test("returns zero pattern contribution when the candidate pattern is absent", () => {
		const result = scoreWith(
			{
				passingScore: 0,
				weights: { domainWeight: 0, patternWeight: 1, smtpWeight: 0 },
			},
			createCandidate(),
			new Map([[EmailPattern.FirstName, 2]]),
		);

		expect(result).toMatchObject({ success: true, confidence: 0 });
	});

	test("passes with catch-all and 3/4 pattern found", () => {
		const result = scoreWith(
			inferredEmailConfidenceScorerConfig,
			{
				catchAll: "catch-all",
				domainConfidence: 100,
				email: "alice.smith@example.com",
				pattern: EmailPattern.FirstNameDotLastName,
				smtpVerificationResult: {
					status: "accepted",
					code: 250,
					message: "mailbox accepted",
				},
			},
			new Map([
				[EmailPattern.FirstNameDotLastName, 3],
				[EmailPattern.FirstName, 1],
			]),
		);

		expect(result).toHaveProperty("success", true);
		expect(
			(result as SuccessfulEmailInferenceResults).confidence,
		).toBeGreaterThanOrEqual(inferredEmailConfidenceScorerConfig.passingScore);
	});

	test("uses the SMTP profile for a non-catch-all accepted candidate", () => {
		const result = scoreWith(
			inferredEmailConfidenceScorerConfig,
			{
				catchAll: "not-catch-all",
				domainConfidence: 100,
				email: "alice.smith@example.com",
				pattern: EmailPattern.FirstNameDotLastName,
				smtpVerificationResult: {
					status: "accepted",
					code: 250,
					message: "mailbox accepted",
				},
			},
			new Map(),
			smtpInferredEmailConfidenceScorerConfig,
		);

		expect(result).toHaveProperty("success", true);
		expect(
			(result as SuccessfulEmailInferenceResults).confidence,
		).toBeGreaterThanOrEqual(90);
	});

	test("slight majority catch-all passes with low score", () => {
		const result = scoreWith(
			inferredEmailConfidenceScorerConfig,
			{
				catchAll: "catch-all",
				domainConfidence: 100,
				email: "alice.smith@example.com",
				pattern: EmailPattern.FirstNameDotLastName,
				smtpVerificationResult: {
					status: "accepted",
					code: 250,
					message: "mailbox accepted",
				},
			},
			new Map([
				[EmailPattern.FirstNameDotLastName, 2],
				[EmailPattern.FirstName, 1],
			]),
		);

		expect(result).toHaveProperty("success", true);
		expect((result as SuccessfulEmailInferenceResults).confidence).lessThan(80);
	});

	test("single email passes with very low score", () => {
		const result = scoreWith(
			inferredEmailConfidenceScorerConfig,
			{
				catchAll: "catch-all",
				domainConfidence: 100,
				email: "alice.smith@example.com",
				pattern: EmailPattern.FirstNameDotLastName,
				smtpVerificationResult: {
					status: "accepted",
					code: 250,
					message: "mailbox accepted",
				},
			},
			new Map([[EmailPattern.FirstNameDotLastName, 1]]),
		);

		expect(result).toHaveProperty("success", true);
		expect((result as SuccessfulEmailInferenceResults).confidence).toBeLessThan(
			75,
		);
	});

	test("catch all, 1/2 dominance fails", () => {
		const smtpCatchAllRes = scoreWith(
			inferredEmailConfidenceScorerConfig,
			{
				catchAll: "catch-all",
				domainConfidence: 100,
				email: "alice.smith@example.com",
				pattern: EmailPattern.FirstNameDotLastName,
				smtpVerificationResult: {
					status: "accepted",
					code: 250,
					message: "mailbox accepted",
				},
			},
			new Map([
				[EmailPattern.FirstNameDotLastName, 3],
				[EmailPattern.FirstName, 2],
				[EmailPattern.FirstInitialLastName, 1],
			]),
		);

		const smtpUnknownRes = scoreWith(
			inferredEmailConfidenceScorerConfig,
			{
				catchAll: "unknown",
				domainConfidence: 100,
				email: "alice.smith@example.com",
				pattern: EmailPattern.FirstNameDotLastName,
				smtpVerificationResult: {
					status: "unknown",
					message: "error attempting smtp",
				},
			},
			new Map([
				[EmailPattern.FirstNameDotLastName, 1],
				[EmailPattern.FirstInitialLastName, 1],
			]),
		);

		expect(smtpCatchAllRes).toHaveProperty("success", false);
		expect(smtpUnknownRes).toHaveProperty("success", false);
	});

	test("accepts a score equal to the passing threshold", () => {
		const result = scoreWith(
			{
				passingScore: 25,
				weights: { domainWeight: 1, patternWeight: 0, smtpWeight: 0 },
			},
			createCandidate({ domainConfidence: 50 }),
		);

		expect(result).toMatchObject({ success: true, confidence: 25 });
	});

	test("returns the configured failure reason below the passing threshold", () => {
		const result = scoreWith(
			{
				passingScore: 26,
				weights: { domainWeight: 1, patternWeight: 0, smtpWeight: 0 },
			},
			createCandidate({ domainConfidence: 50 }),
		);

		expect(result).toEqual({
			success: false,
			reason: "Inference failed to meet the passing score of 26",
		});
	});

	test("clamps a negative passing score to zero", () => {
		const result = scoreWith(
			{
				passingScore: -1,
				weights: { domainWeight: 1, patternWeight: 0, smtpWeight: 0 },
			},
			createCandidate({ domainConfidence: 0 }),
		);

		expect(result).toMatchObject({ success: true, confidence: 0 });
	});

	test("clamps a passing score above 100 to 100", () => {
		const result = scoreWith(
			{
				passingScore: 101,
				weights: { domainWeight: 1, patternWeight: 0, smtpWeight: 0 },
			},
			createCandidate({ domainConfidence: 0 }),
		);

		expect(result).toEqual({
			success: false,
			reason: "Inference failed to meet the passing score of 100",
		});
	});

	test("maps a conflicting catch-all result to unknown on success", () => {
		const result = scoreWith(
			{
				passingScore: 0,
				weights: { domainWeight: 1, patternWeight: 0, smtpWeight: 0 },
			},
			createCandidate({ catchAll: "conflicting" }),
		);

		expect(result).toMatchObject({ success: true, catchAll: "unknown" });
	});

	test("scores a single candidate", () => {
		const scorer = new InferredEmailConfidenceScorer({
			passingScore: 0,
			weights: { domainWeight: 1, patternWeight: 0, smtpWeight: 0 },
		});

		const result = scorer.scoreSingleCandidate(
			createCandidate({ email: "second@example.com", domainConfidence: 80 }),
			new Map(),
		);

		expect(result).toHaveProperty("success", true);
		expect(result).toHaveProperty("confidence", expect.any(Number));
	});
});
