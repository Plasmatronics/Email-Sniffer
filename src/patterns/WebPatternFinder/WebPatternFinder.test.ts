import { describe, expect, test, vi } from "vitest";
import type {
	EmailInferenceCandidate,
	EmailInferenceRequest,
	EmailInferenceResults,
} from "../../application";
import type { DomainResult, DomainSearchResults } from "../../domain";
import type { DomainResultAndPatternAggregator } from "../../email-inference";
import type { InferredEmailConfidenceScorer } from "../../email-inference";
import { EmailPattern, type KnownEmailPattern } from "../emailPatterns";
import type { WebSearchCollector } from "../../evidence";
import type { SMTPVerificationResult, SMTPVerifier } from "../../verification";
import { WebPatternFinder } from "./WebPatternFinder";

const MX_RECORDS = ["mx.example.com"];
const ACCEPTED: SMTPVerificationResult = {
	status: "accepted",
	code: 250,
	message: "mailbox accepted",
};

function createDomainResult(values: Partial<DomainResult> = {}): DomainResult {
	return {
		domain: "example.com",
		mxRecords: MX_RECORDS,
		domainConfidence: 100,
		catchAll: "unknown",
		count: 1,
		...values,
	};
}

function createSearchResults(
	values: Partial<DomainSearchResults> = {},
): DomainSearchResults {
	return {
		domainResults: [createDomainResult()],
		patternFreq: new Map(),
		serpConducted: false,
		...values,
	};
}

function createRequest(): EmailInferenceRequest {
	return {
		firstName: "Alice",
		lastName: "Smith",
		companyUrl: "https://example.com",
	};
}

function createSuccessfulResult(
	candidate: EmailInferenceCandidate,
): EmailInferenceResults {
	return {
		catchAll:
			candidate.catchAll === "conflicting" ? "unknown" : candidate.catchAll,
		confidence: candidate.domainConfidence,
		success: true,
		pattern: candidate.pattern,
		inferredEmail: candidate.email,
	};
}

function createFinder(
	webSearchEvidence: unknown[] = [],
	webSearchAggregation = {
		domainResults: [],
		patternFreq: new Map<KnownEmailPattern, number>(),
	},
	combinedAggregation = {
		domainResults: [createDomainResult()],
		patternFreq: new Map<KnownEmailPattern, number>([
			[EmailPattern.FirstNameDotLastName, 1],
		]),
	},
): {
	finder: WebPatternFinder;
	collect: ReturnType<typeof vi.fn>;
	aggregateEvidence: ReturnType<typeof vi.fn>;
	aggregateResults: ReturnType<typeof vi.fn>;
	verify: ReturnType<typeof vi.fn>;
	score: ReturnType<typeof vi.fn>;
} {
	const collect = vi.fn().mockResolvedValue(webSearchEvidence);
	const webSearchEvidenceCollector = {
		collect,
	} as unknown as WebSearchCollector;
	const aggregateEvidence = vi.fn().mockResolvedValue(webSearchAggregation);
	const aggregateResults = vi.fn().mockReturnValue(combinedAggregation);
	const domainResultAndPatternAggregator = {
		aggregateEvidence,
		aggregateResults,
	} as unknown as DomainResultAndPatternAggregator;
	const verify = vi.fn().mockResolvedValue(ACCEPTED);
	const smtpVerifier = { verify } as unknown as SMTPVerifier;
	const score = vi.fn((candidate: EmailInferenceCandidate) =>
		createSuccessfulResult(candidate),
	);
	const inferredEmailConfidenceScorer = {
		scoreSingleCandidate: score,
	} as unknown as InferredEmailConfidenceScorer;

	return {
		finder: new WebPatternFinder(
			webSearchEvidenceCollector,
			domainResultAndPatternAggregator,
			smtpVerifier,
			inferredEmailConfidenceScorer,
		),
		collect,
		aggregateEvidence,
		aggregateResults,
		verify,
		score,
	};
}

describe("WebPatternFinder", () => {
	test("returns a candidate from the most popular combined pattern", async () => {
		const topDomain = createDomainResult({
			domain: "higher-confidence.com",
			domainConfidence: 90,
		});
		const { finder, collect, aggregateEvidence, aggregateResults, verify } =
			createFinder(
				[{ email: "alice.smith@higher-confidence.com" }],
				{
					domainResults: [],
					patternFreq: new Map(),
				},
				{
					domainResults: [topDomain],
					patternFreq: new Map([[EmailPattern.FirstNameDotLastName, 4]]),
				},
			);

		const result = await finder.findPatterns(
			createSearchResults(),
			createRequest(),
		);

		expect(result).toMatchObject({
			success: true,
			inferredEmail: "alice.smith@higher-confidence.com",
			pattern: EmailPattern.FirstNameDotLastName,
		});
		expect(collect).toHaveBeenCalledWith({
			companyUrl: "https://example.com",
			topChoiceDomain: "example.com",
		});
		expect(aggregateEvidence).toHaveBeenCalledOnce();
		expect(aggregateResults).toHaveBeenCalledOnce();
		expect(verify).toHaveBeenCalledWith(
			"alice.smith@higher-confidence.com",
			MX_RECORDS,
		);
	});

	test("reuses existing evidence without repeating a previously conducted SERP", async () => {
		const {
			finder,
			collect,
			aggregateEvidence,
			aggregateResults,
			verify,
			score,
		} = createFinder();
		const patternFreq = new Map<KnownEmailPattern, number>([
			[EmailPattern.FirstNameDotLastName, 3],
		]);

		const result = await finder.findPatterns(
			createSearchResults({ serpConducted: true, patternFreq }),
			createRequest(),
		);

		expect(result).toMatchObject({
			success: true,
			inferredEmail: "alice.smith@example.com",
			pattern: EmailPattern.FirstNameDotLastName,
		});
		expect(collect).not.toHaveBeenCalled();
		expect(aggregateEvidence).not.toHaveBeenCalled();
		expect(aggregateResults).not.toHaveBeenCalled();
		expect(verify).toHaveBeenCalledWith("alice.smith@example.com", MX_RECORDS);
		expect(score).toHaveBeenCalledWith(
			expect.objectContaining({
				email: "alice.smith@example.com",
				smtpVerificationResult: ACCEPTED,
			}),
			patternFreq,
		);
	});

	test("returns failure when previously searched evidence has no pattern", async () => {
		const { finder, collect } = createFinder();

		const result = await finder.findPatterns(
			createSearchResults({ serpConducted: true }),
			createRequest(),
		);

		expect(result).toMatchObject({
			success: false,
			reason: expect.stringContaining(
				"Could not retrieve top pattern or domain result",
			),
		});
		expect(collect).not.toHaveBeenCalled();
	});

	test("returns failure when previously searched evidence has no eligible domain", async () => {
		const { finder, collect } = createFinder();

		const result = await finder.findPatterns(
			createSearchResults({
				serpConducted: true,
				domainResults: [createDomainResult({ catchAll: "not-catch-all" })],
				patternFreq: new Map([[EmailPattern.FirstNameDotLastName, 3]]),
			}),
			createRequest(),
		);

		expect(result).toMatchObject({
			success: false,
			reason: expect.stringContaining(
				"Could not retrieve top pattern or domain result",
			),
		});
		expect(collect).not.toHaveBeenCalled();
	});

	test.each([false, true])(
		"returns failure when the scorer rejects the candidate (serpConducted: %s)",
		async (serpConducted) => {
			const { finder, score } = createFinder();
			score.mockReturnValue({
				success: false,
				reason: "score below threshold",
			});

			const result = await finder.findPatterns(
				createSearchResults({
					serpConducted,
					patternFreq: new Map([[EmailPattern.FirstNameDotLastName, 3]]),
				}),
				createRequest(),
			);

			expect(result).toMatchObject({
				success: false,
				reason: expect.stringContaining("No suitable candidates found"),
			});
		},
	);

	test("passes the combined pattern frequencies to the scorer", async () => {
		const originalPatternFreq = new Map<KnownEmailPattern, number>([
			[EmailPattern.FirstNameDotLastName, 2],
		]);
		const combinedPatternFreq = new Map<KnownEmailPattern, number>([
			[EmailPattern.FirstNameDotLastName, 5],
		]);
		const { finder, score } = createFinder(
			[],
			{ domainResults: [], patternFreq: new Map() },
			{
				domainResults: [createDomainResult()],
				patternFreq: combinedPatternFreq,
			},
		);

		await finder.findPatterns(
			createSearchResults({ patternFreq: originalPatternFreq }),
			createRequest(),
		);

		expect(score).toHaveBeenCalledWith(expect.anything(), combinedPatternFreq);
	});
});
