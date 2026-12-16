import { describe, expect, test, vi } from "vitest";
import type {
	EmailInferenceRequest,
	EmailInferenceResults,
	SuccessfulEmailInferenceResults,
} from "../../application";
import type { DomainSearchResults } from "../../domain";
import type { SMTPPatternFinder } from "../SMTPPatternFinder";
import type { WebPatternFinder } from "../WebPatternFinder";
import { PatternFinder } from "./PatternFinder";
import { EmailPattern } from "../emailPatterns";

const searchResults = {
	domainResults: [],
	patternFreq: new Map(),
	serpConducted: false,
} as DomainSearchResults;

const inferenceRequest: EmailInferenceRequest = {
	firstName: "Alice",
	lastName: "Smith",
	companyUrl: "https://example.com",
};

const successfulResult: SuccessfulEmailInferenceResults = {
	catchAll: "not-catch-all",
	confidence: 90,
	success: true,
	pattern: EmailPattern.FirstNameLastName,
	inferredEmail: "alice.smith@example.com",
};

const failedResult: EmailInferenceResults = {
	success: false,
	reason: "strategy failed",
};

function createFinder(
	smtpResult: EmailInferenceResults = failedResult,
	webResult: EmailInferenceResults = failedResult,
) {
	const smtpFindPatterns = vi.fn().mockResolvedValue(smtpResult);
	const webFindPatterns = vi.fn().mockResolvedValue(webResult);
	const smtpPatternFinder = {
		findPatterns: smtpFindPatterns,
	} as unknown as SMTPPatternFinder;
	const webPatternFinder = {
		findPatterns: webFindPatterns,
	} as unknown as WebPatternFinder;

	return {
		finder: new PatternFinder(smtpPatternFinder, webPatternFinder),
		smtpFindPatterns,
		webFindPatterns,
	};
}

describe("PatternFinder", () => {
	test("returns the SMTP result without invoking the web strategy", async () => {
		const { finder, smtpFindPatterns, webFindPatterns } =
			createFinder(successfulResult);

		const result = await finder.findPatterns(searchResults, inferenceRequest);

		expect(result).toEqual(successfulResult);
		expect(smtpFindPatterns).toHaveBeenCalledWith(
			searchResults,
			inferenceRequest,
		);
		expect(webFindPatterns).not.toHaveBeenCalled();
	});

	test("falls back to the web strategy when SMTP fails", async () => {
		const { finder, smtpFindPatterns, webFindPatterns } = createFinder(
			failedResult,
			successfulResult,
		);

		const result = await finder.findPatterns(searchResults, inferenceRequest);

		expect(result).toEqual(successfulResult);
		expect(smtpFindPatterns).toHaveBeenCalledOnce();
		expect(webFindPatterns).toHaveBeenCalledWith(
			searchResults,
			inferenceRequest,
		);
	});

	test("throws an aggregate error when both strategies fail", async () => {
		const { finder } = createFinder(
			{ success: false, reason: "SMTP failed" },
			{ success: false, reason: "web failed" },
		);

		await expect(
			finder.findPatterns(searchResults, inferenceRequest),
		).rejects.toMatchObject({
			name: "AggregateError",
			message: "Pattern search failed with all applicable strategies",
			errors: ["SMTP failed", "web failed"],
		});
	});
});
