import { describe, expect, test, vi } from "vitest";
import type {
	EmailInferenceCandidate,
	EmailInferenceRequest,
	EmailInferenceResults,
} from "../../application";
import type { DomainResult, DomainSearchResults } from "../../domain";
import { VerificationResult } from "../../domain";
import type {
	InferredEmailConfidenceScorer,
	PatternFrequencies,
} from "../../email-inference";
import { EmailPattern } from "../emailPatterns";
import type { SMTPVerificationResult, SMTPVerifier } from "../../verification";
import { SMTPPatternFinder } from "./SMTPPatternFinder";
import { smtpInferredEmailConfidenceScorerConfig } from "../../config";

const MX_RECORDS = ["mx.example.com"];
const ACCEPTED: SMTPVerificationResult = {
	status: "accepted",
	code: 250,
	message: "mailbox accepted",
};
const REJECTED: SMTPVerificationResult = {
	status: "rejected",
	code: 550,
	message: "mailbox unavailable",
};

function createDomainResult(values: Partial<DomainResult> = {}): DomainResult {
	return {
		domain: "example.com",
		source: "https://example.com/contact",
		verificationResult: VerificationResult.Pass,
		mxRecords: MX_RECORDS,
		domainConfidence: 100,
		catchAll: "unknown",
		count: 1,
		...values,
	};
}

function createSearchResults(
	domainResults: DomainResult[],
	patternMaps: DomainSearchResults["patternMaps"] = new Map(),
): DomainSearchResults {
	return {
		domainResults,
		patternMaps: new Map(
			domainResults.map(({ domain }) => [
				domain,
				patternMaps.get(domain) ?? new Map(),
			]),
		),
		serpConducted: false,
	};
}

function createRequest(
	firstName = "Alice",
	lastName = "Smith",
): EmailInferenceRequest {
	return {
		firstName,
		lastName,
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
	verify: (
		email: string,
		mxRecords: string[],
	) => Promise<SMTPVerificationResult>,
): {
	finder: SMTPPatternFinder;
	verify: ReturnType<typeof vi.fn>;
	score: ReturnType<typeof vi.fn>;
} {
	const verifyMock = vi.fn(verify);
	const smtpVerifier = { verify: verifyMock } as unknown as SMTPVerifier;
	const score = vi.fn((candidate: EmailInferenceCandidate) =>
		createSuccessfulResult(candidate),
	);
	const scorer = {
		scoreSingleCandidate: score,
	} as unknown as InferredEmailConfidenceScorer;

	return {
		finder: new SMTPPatternFinder(smtpVerifier, scorer, {
			catchAllEmailLocalPart: "catch-all-test",
			emailScoringConfig: smtpInferredEmailConfidenceScorerConfig,
		}),
		verify: verifyMock,
		score,
	};
}

describe("SMTPPatternFinder", () => {
	test("scores a candidate with the empty pattern map supplied for its domain", async () => {
		const { finder, score } = createFinder(async (email) =>
			email.startsWith("catch-all-test@") ? REJECTED : ACCEPTED,
		);
		const searchResults = createSearchResults([createDomainResult()]);

		await finder.findPatterns(searchResults, createRequest());

		expect(score).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ email: "alice.smith@example.com" }),
			new Map(),
			smtpInferredEmailConfidenceScorerConfig,
		);
	});

	test("scores each accepted candidate using only its own domain's pattern map", async () => {
		const { finder, score } = createFinder(async (email) =>
			email.startsWith("catch-all-test@") ? REJECTED : ACCEPTED,
		);
		const firstPatterns: PatternFrequencies = new Map([
			[EmailPattern.FirstName, 2],
		]);
		const secondPatterns: PatternFrequencies = new Map([
			[EmailPattern.FirstNameDotLastName, 5],
		]);
		const searchResults = createSearchResults(
			[createDomainResult(), createDomainResult({ domain: "other.example" })],
			new Map([
				["example.com", firstPatterns],
				["other.example", secondPatterns],
			]),
		);
		score.mockReturnValueOnce({
			success: false,
			reason: "Insufficient confidence",
		});

		await finder.findPatterns(searchResults, createRequest());

		expect(score.mock.calls).toEqual([
			[
				expect.objectContaining({ email: "alice.smith@example.com" }),
				firstPatterns,
				smtpInferredEmailConfidenceScorerConfig,
			],
			[
				expect.objectContaining({ email: "alice.smith@other.example" }),
				secondPatterns,
				smtpInferredEmailConfidenceScorerConfig,
			],
		]);
	});

	test("returns the first accepted candidate for a non-catch-all domain", async () => {
		const { finder, verify } = createFinder(async (email) =>
			email === "alice.smith@example.com" ? ACCEPTED : REJECTED,
		);

		const result = await finder.findPatterns(
			createSearchResults([createDomainResult()]),
			createRequest(),
		);

		expect(result).toMatchObject({
			success: true,
			inferredEmail: "alice.smith@example.com",
			pattern: EmailPattern.FirstNameDotLastName,
		});
		expect(verify).toHaveBeenCalledWith(
			"catch-all-test@example.com",
			MX_RECORDS,
		);
		expect(verify).toHaveBeenCalledWith("alice.smith@example.com", MX_RECORDS);
	});

	test("tries later patterns when an earlier candidate is rejected", async () => {
		const { finder, verify } = createFinder(async (email) =>
			email === "smith.alice@example.com" ? ACCEPTED : REJECTED,
		);

		const result = await finder.findPatterns(
			createSearchResults([createDomainResult()]),
			createRequest(),
		);

		expect(result).toMatchObject({
			success: true,
			inferredEmail: "smith.alice@example.com",
			pattern: EmailPattern.LastNameDotFirstName,
		});
		expect(verify).toHaveBeenCalledTimes(3);
	});

	test("reuses cached catch-all verification on a later call", async () => {
		const { finder, verify, score } = createFinder(async (email) =>
			email.startsWith("catch-all-test@") ? REJECTED : ACCEPTED,
		);
		const firstDomainResult = createDomainResult({ domainConfidence: 60 });
		const secondDomainResult = createDomainResult({ domainConfidence: 90 });

		await finder.findPatterns(
			createSearchResults([firstDomainResult]),
			createRequest(),
		);
		const result = await finder.findPatterns(
			createSearchResults([secondDomainResult]),
			createRequest(),
		);

		expect(result).toMatchObject({ success: true, confidence: 90 });
		expect(verify).toHaveBeenCalledTimes(3);
		expect(score).toHaveBeenCalledTimes(2);
	});

	test("does not reuse a candidate from a previous inference request", async () => {
		const { finder } = createFinder(async (email) =>
			email.startsWith("catch-all-test@") ? REJECTED : ACCEPTED,
		);

		await finder.findPatterns(
			createSearchResults([createDomainResult()]),
			createRequest("Alice", "Smith"),
		);
		const result = await finder.findPatterns(
			createSearchResults([createDomainResult()]),
			createRequest("Bob", "Jones"),
		);

		expect(result).toMatchObject({
			success: true,
			inferredEmail: "bob.jones@example.com",
		});
	});
});
