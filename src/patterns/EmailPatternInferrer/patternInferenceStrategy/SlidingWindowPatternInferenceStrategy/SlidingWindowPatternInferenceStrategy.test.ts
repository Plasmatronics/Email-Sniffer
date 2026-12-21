import { describe, expect, test } from "vitest";
import type { ExtractedEmail } from "../../../../processing/EmailExtractor";
import { EmailPattern } from "../../../emailPatterns";
import type { PatternInferenceContext } from "../patternInferenceStrategy.types";
import { SlidingWindowPatternInferenceStrategy } from "./SlidingWindowPatternInferenceStrategy";

const createContext = (
	email: string,
	chunkedDocument: string[] = ["Alice", "Brown", email],
	wordIndex = 2,
	patternEligible = true,
): PatternInferenceContext => ({
	emailExtraction: {
		email,
		wordIndex,
		patternEligible,
	} satisfies ExtractedEmail,
	chunkedDocument,
});

const PATTERN_CASES = [
	["alice.brown", EmailPattern.FirstNameDotLastName],
	["brown.alice", EmailPattern.LastNameDotFirstName],
	["a.brown", EmailPattern.FirstInitialDotLastName],
	["alice.b", EmailPattern.FirstNameDotLastInitial],
	["alicebrown", EmailPattern.FirstNameLastName],
	["brownalice", EmailPattern.LastNameFirstName],
	["abrown", EmailPattern.FirstInitialLastName],
	["aliceb", EmailPattern.FirstNameLastInitial],
	["browna", EmailPattern.LastNameFirstInitial],
	["ab", EmailPattern.FirstInitialLastInitial],
	["alice", EmailPattern.FirstName],
	["brown", EmailPattern.LastName],
	["alice-brown", EmailPattern.FirstNameHyphenLastName],
	["alice_brown", EmailPattern.FirstNameUnderscoreLastName],
] as const;

describe("SlidingWindowPatternInferenceStrategy", () => {
	test.each(PATTERN_CASES)(
		"infers the %s pattern from a nearby name",
		(localPart, pattern) => {
			const email = `${localPart}@example.com`;
			const strategy = new SlidingWindowPatternInferenceStrategy();

			const result = strategy.findPattern(createContext(email));

			expect(result).toEqual({ email, pattern, patternEligible: true });
		},
	);

	test("infers a pattern from a following name", () => {
		const email = "alice.brown@example.com";
		const strategy = new SlidingWindowPatternInferenceStrategy();

		const result = strategy.findPattern(
			createContext(email, [email, "Alice", "Brown"], 0),
		);

		expect(result).toEqual({
			email,
			pattern: EmailPattern.FirstNameDotLastName,
			patternEligible: true,
		});
	});

	test("expands the backward window until it finds a name", () => {
		const email = "alice.brown@example.com";
		const strategy = new SlidingWindowPatternInferenceStrategy();

		const result = strategy.findPattern(
			createContext(
				email,
				["Alice", "Brown", "noise", "noise", "noise", email],
				5,
			),
		);

		expect(result?.pattern).toBe(EmailPattern.FirstNameDotLastName);
	});

	test("expands the forward window until it finds a name", () => {
		const email = "alice.brown@example.com";
		const strategy = new SlidingWindowPatternInferenceStrategy();

		const result = strategy.findPattern(
			createContext(
				email,
				[email, "noise", "noise", "noise", "Alice", "Brown"],
				0,
			),
		);

		expect(result?.pattern).toBe(EmailPattern.FirstNameDotLastName);
	});

	test("normalizes diacritics in nearby names", () => {
		const email = "jose.nunez@example.com";
		const strategy = new SlidingWindowPatternInferenceStrategy();

		const result = strategy.findPattern(
			createContext(email, ["José", "Núñez", email]),
		);

		expect(result?.pattern).toBe(EmailPattern.FirstNameDotLastName);
	});

	test("removes punctuation from nearby names", () => {
		const email = "maryjane.oneil@example.com";
		const strategy = new SlidingWindowPatternInferenceStrategy();

		const result = strategy.findPattern(
			createContext(email, ["Mary-Jane", "O'Neil", email]),
		);

		expect(result?.pattern).toBe(EmailPattern.FirstNameDotLastName);
	});

	test("matches email local parts case-insensitively", () => {
		const email = "ALICE.BROWN@example.com";
		const strategy = new SlidingWindowPatternInferenceStrategy();

		const result = strategy.findPattern(createContext(email));

		expect(result).toEqual({
			email,
			pattern: EmailPattern.FirstNameDotLastName,
			patternEligible: true,
		});
	});

	test("returns unknown for a valid email with no matching nearby name", () => {
		const email = "support@example.com";
		const strategy = new SlidingWindowPatternInferenceStrategy();

		const result = strategy.findPattern(createContext(email));

		expect(result).toEqual({
			email,
			pattern: EmailPattern.Unknown,
			patternEligible: false,
		});
	});

	test("returns unknown for an ineligible email", () => {
		const email = "alice.brown@example.com";
		const strategy = new SlidingWindowPatternInferenceStrategy();

		const result = strategy.findPattern(
			createContext(email, undefined, undefined, false),
		);

		expect(result).toEqual({
			email,
			pattern: EmailPattern.Unknown,
			patternEligible: false,
		});
	});

	test("returns no inference for an invalid email", () => {
		const strategy = new SlidingWindowPatternInferenceStrategy();

		const result = strategy.findPattern(createContext("not-an-email"));

		expect(result).toBeUndefined();
	});
});
