import { slidingWindowPatternInferenceStrategyConfig } from "../../../../config";
import { describe, expect, test, vi } from "vitest";
import type { ExtractedEmail } from "../../../../processing/EmailExtractor";
import { EmailPattern } from "../../../emailPatterns";
import type { PatternInferenceContext } from "../patternInferenceStrategy.types";
import { SlidingWindowPatternInferenceStrategy } from "./SlidingWindowPatternInferenceStrategy";
import { CompromisePeopleFinder } from "../../../../integrations/CompromisePeopleFinder";
import type { DictionaryClient, PeopleFinder } from "../../../../integrations";
import type { SlidingWindowPatternInferenceStrategyConfig } from "./SlidingWindowPatternInferenceStrategy";

const createStrategy = (
	config: Partial<SlidingWindowPatternInferenceStrategyConfig> = {},
	dictionaryClient: DictionaryClient = { hasWord: () => false },
	peopleFinder: PeopleFinder = new CompromisePeopleFinder(),
) =>
	new SlidingWindowPatternInferenceStrategy(
		{ ...slidingWindowPatternInferenceStrategyConfig, ...config },
		dictionaryClient,
		peopleFinder,
	);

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
	describe("noise validation", () => {
		test.each([
			{
				firstKnown: false,
				lastKnown: false,
				personFound: false,
				accepted: true,
			},
			{
				firstKnown: true,
				lastKnown: false,
				personFound: false,
				accepted: true,
			},
			{
				firstKnown: false,
				lastKnown: true,
				personFound: false,
				accepted: true,
			},
			{ firstKnown: true, lastKnown: true, personFound: true, accepted: true },
			{
				firstKnown: true,
				lastKnown: true,
				personFound: false,
				accepted: false,
			},
		])(
			"first dictionary match=$firstKnown, last=$lastKnown, person=$personFound",
			({ firstKnown, lastKnown, personFound, accepted }) => {
				const strategy = createStrategy(
					{},
					{
						hasWord: (word) =>
							word === "alice" ? firstKnown : word === "brown" && lastKnown,
					},
					{ findPeople: () => [], includesPerson: () => personFound },
				);
				const email = "alice.brown@example.com";

				expect(strategy.findPattern(createContext(email))).toEqual(
					accepted
						? {
								email,
								pattern: EmailPattern.FirstNameDotLastName,
								patternEligible: true,
							}
						: undefined,
				);
			},
		);

		test("does not run person extraction before an email pattern matches", () => {
			const includesPerson = vi.fn(() => true);
			const strategy = createStrategy(
				{},
				{ hasWord: () => true },
				{ findPeople: () => [], includesPerson },
			);
			strategy.findPattern(createContext("unrelated@example.com"));

			expect(includesPerson).not.toHaveBeenCalled();
		});

		test.each(["backward", "forward"] as const)(
			"passes bounded original context when scanning %s",
			(direction) => {
				const email = "jose.garcia@example.com";
				const words =
					direction === "backward"
						? ["Outside", "Contact", "José", "García", email, "Outside"]
						: ["Outside", email, "José", "García", "Today", "Outside"];
				const includesPerson = vi.fn(() => true);
				const strategy = createStrategy(
					{ windowSize: 2, patternContextRange: 1 },
					{ hasWord: () => true },
					{ findPeople: () => [], includesPerson },
				);
				strategy.findPattern(
					createContext(email, words, direction === "backward" ? 4 : 1),
				);

				expect(includesPerson).toHaveBeenCalledWith(
					"jose",
					"garcia",
					direction === "backward"
						? `Contact José García ${email}`
						: `${email} José García Today`,
				);
			},
		);

		test.each(["backward", "forward"] as const)(
			"clips context at document edges when scanning %s",
			(direction) => {
				const email = "alice.brown@example.com";
				const words =
					direction === "backward"
						? ["Alice", "Brown", email]
						: [email, "Alice", "Brown"];
				const includesPerson = vi.fn(() => true);
				const strategy = createStrategy(
					{ windowSize: 2 },
					{ hasWord: () => true },
					{ findPeople: () => [], includesPerson },
				);
				strategy.findPattern(
					createContext(email, words, direction === "backward" ? 2 : 0),
				);

				expect(includesPerson).toHaveBeenCalledWith(
					"alice",
					"brown",
					words.join(" "),
				);
			},
		);

		test("continues searching after rejecting a matching noise candidate", () => {
			const email = "ab@example.com";
			const strategy = createStrategy(
				{ windowSize: 2 },
				{ hasWord: () => true },
				{
					findPeople: () => [],
					includesPerson: (first, last) =>
						first === "alice" && last === "brown",
				},
			);

			expect(
				strategy.findPattern(
					createContext(
						email,
						["Alice", "Brown", "Account", "Billing", email],
						4,
					),
				),
			).toEqual({
				email,
				pattern: EmailPattern.FirstInitialLastInitial,
				patternEligible: true,
			});
		});
	});

	test.each([
		{ first: "José", last: "García", localPart: "jose.garcia" },
		{ first: "Patrick", last: "O'Connor", localPart: "patrick.oconnor" },
		{ first: "Sarah", last: "Smith-Jones", localPart: "sarah.smithjones" },
	])(
		"uses shared normalization through person validation for $first $last",
		({ first, last, localPart }) => {
			const strategy = createStrategy(
				{ wordRange: 10, windowSize: 2, patternContextRange: 10 },
				// Exercise person validation regardless of the installed dictionary's vocabulary.
				{ hasWord: () => true },
				new CompromisePeopleFinder(),
			);
			const email = `${localPart}@example.com`;

			expect(
				strategy.findPattern(createContext(email, [first, last, email])),
			).toEqual({
				email,
				pattern: EmailPattern.FirstNameDotLastName,
				patternEligible: true,
			});
		},
	);

	describe.each(["backward", "forward"] as const)(
		"%s scanning",
		(direction) => {
			const email = "alice.brown@example.com";
			const contextFor = (words: string[]) =>
				direction === "backward"
					? createContext(email, [...words, email], words.length)
					: createContext(email, [email, ...words], 0);

			test.each([2, 3, 4])(
				"matches names spanning a %i-word window",
				(windowSize) => {
					const strategy = createStrategy({
						wordRange: 10,
						windowSize,
					});
					const words = [
						"Alice",
						...Array<string>(windowSize - 2).fill("noise"),
						"Brown",
					];

					expect(strategy.findPattern(contextFor(words))?.pattern).toBe(
						EmailPattern.FirstNameDotLastName,
					);
				},
			);

			test.each([2, 3, 4])(
				"rejects names spanning more than a %i-word window",
				(windowSize) => {
					const strategy = createStrategy({
						wordRange: 10,
						windowSize,
					});
					const words = [
						"Alice",
						...Array<string>(windowSize - 1).fill("noise"),
						"Brown",
					];

					expect(strategy.findPattern(contextFor(words))).toBeUndefined();
				},
			);

			test("includes names at the range boundary", () => {
				const strategy = createStrategy({
					wordRange: 4,
					windowSize: 2,
				});
				const words =
					direction === "backward"
						? ["noise", "Alice", "Brown", "noise", "noise"]
						: ["noise", "noise", "Alice", "Brown", "noise"];

				expect(strategy.findPattern(contextFor(words))?.pattern).toBe(
					EmailPattern.FirstNameDotLastName,
				);
			});

			test("excludes names extending beyond the range", () => {
				const strategy = createStrategy({
					wordRange: 3,
					windowSize: 2,
				});
				const words =
					direction === "backward"
						? ["noise", "Alice", "Brown", "noise", "noise"]
						: ["noise", "noise", "Alice", "Brown", "noise"];

				expect(strategy.findPattern(contextFor(words))).toBeUndefined();
			});

			test("clips a larger window at the document edge", () => {
				const strategy = createStrategy({
					wordRange: 10,
					windowSize: 4,
				});

				expect(
					strategy.findPattern(contextFor(["Alice", "Brown"]))?.pattern,
				).toBe(EmailPattern.FirstNameDotLastName);
			});

			test("searches no words when the range is zero", () => {
				const strategy = createStrategy({
					wordRange: 0,
					windowSize: 3,
				});

				expect(
					strategy.findPattern(contextFor(["Alice", "Brown"])),
				).toBeUndefined();
			});
		},
	);

	test.each(PATTERN_CASES)(
		"infers the %s pattern from a nearby name",
		(localPart, pattern) => {
			const email = `${localPart}@example.com`;
			const strategy = createStrategy(
				slidingWindowPatternInferenceStrategyConfig,
			);

			const result = strategy.findPattern(createContext(email));

			expect(result).toEqual({ email, pattern, patternEligible: true });
		},
	);

	test("infers a pattern from a following name", () => {
		const email = "alice.brown@example.com";
		const strategy = createStrategy(
			slidingWindowPatternInferenceStrategyConfig,
		);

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
		const strategy = createStrategy(
			slidingWindowPatternInferenceStrategyConfig,
		);

		const result = strategy.findPattern(
			createContext(
				email,
				["Alice", "Brown", "noise", "noise", "noise", email],
				5,
			),
		);

		expect(result?.pattern).toBe(EmailPattern.FirstNameDotLastName);
	});

	test("prioritizes the closest document-order pair over a preceding title", () => {
		const email = "vivek@example.com";
		const strategy = createStrategy(
			slidingWindowPatternInferenceStrategyConfig,
		);

		const result = strategy.findPattern(
			createContext(email, ["Applicant:", "Vivek", "Anand", email], 3),
		);

		expect(result).toEqual({
			email,
			pattern: EmailPattern.FirstName,
			patternEligible: true,
		});
	});

	test("preserves non-adjacent name candidates for middle names", () => {
		const email = "vivek.anand@example.com";
		const strategy = createStrategy(
			slidingWindowPatternInferenceStrategyConfig,
		);

		const result = strategy.findPattern(
			createContext(email, ["Vivek", "Kumar", "Anand", email], 3),
		);

		expect(result?.pattern).toBe(EmailPattern.FirstNameDotLastName);
	});

	test("expands the forward window until it finds a name", () => {
		const email = "alice.brown@example.com";
		const strategy = createStrategy(
			slidingWindowPatternInferenceStrategyConfig,
		);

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
		const strategy = createStrategy(
			slidingWindowPatternInferenceStrategyConfig,
		);

		const result = strategy.findPattern(
			createContext(email, ["José", "Núñez", email]),
		);

		expect(result?.pattern).toBe(EmailPattern.FirstNameDotLastName);
	});

	test("removes punctuation from nearby names", () => {
		const email = "maryjane.oneil@example.com";
		const strategy = createStrategy(
			slidingWindowPatternInferenceStrategyConfig,
		);

		const result = strategy.findPattern(
			createContext(email, ["Mary-Jane", "O'Neil", email]),
		);

		expect(result?.pattern).toBe(EmailPattern.FirstNameDotLastName);
	});

	test("matches email local parts case-insensitively", () => {
		const email = "ALICE.BROWN@example.com";
		const strategy = createStrategy(
			slidingWindowPatternInferenceStrategyConfig,
		);

		const result = strategy.findPattern(createContext(email));

		expect(result).toEqual({
			email,
			pattern: EmailPattern.FirstNameDotLastName,
			patternEligible: true,
		});
	});

	test("returns no inference for a valid email with no matching nearby name", () => {
		const email = "support@example.com";
		const strategy = createStrategy(
			slidingWindowPatternInferenceStrategyConfig,
		);

		const result = strategy.findPattern(createContext(email));

		expect(result).toBeUndefined();
	});

	test("returns unknown for an ineligible email", () => {
		const email = "alice.brown@example.com";
		const strategy = createStrategy(
			slidingWindowPatternInferenceStrategyConfig,
		);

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
		const strategy = createStrategy(
			slidingWindowPatternInferenceStrategyConfig,
		);

		const result = strategy.findPattern(createContext("not-an-email"));

		expect(result).toBeUndefined();
	});
});
