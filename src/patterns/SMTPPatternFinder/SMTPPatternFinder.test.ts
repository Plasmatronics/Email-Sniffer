import { describe, expect, test, vi } from "vitest";
import type {
	DomainResult,
	EmailInferenceCandidate,
	EmailInferenceRequest,
	EmailInferenceResults,
} from "../../application";
import type { DomainSearchResults } from "../../domain";
import type { InferredEmailConfidenceScorer } from "../../email-inference";
import { EmailPattern } from "../emailPatterns";
import type { SMTPVerificationResult, SMTPVerifier } from "../../verification";
import { SMTPPatternFinder } from "./SMTPPatternFinder";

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
		mxRecords: MX_RECORDS,
		domainConfidence: 100,
		catchAll: "unknown",
		count: 1,
		...values,
	};
}

function createSearchResults(
	domainResults: DomainResult[],
): DomainSearchResults {
	return {
		domainResults,
		patternFreq: new Map(),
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
		}),
		verify: verifyMock,
		score,
	};
}

describe("SMTPPatternFinder", () => {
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
