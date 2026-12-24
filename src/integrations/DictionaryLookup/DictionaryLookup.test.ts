import { beforeAll, describe, expect, test } from "vitest";
import { DictionaryLookup } from "./DictionaryLookup";

describe("DictionaryLookup", () => {
	let lookup: DictionaryLookup;

	beforeAll(() => {
		lookup = new DictionaryLookup();
	});

	test.each(["apple", "dictionary", "zebra"])(
		"finds the dictionary word %s immediately after construction",
		(word) => {
			expect(lookup.hasWord(word)).toBe(true);
		},
	);

	test("returns false for a word absent from the dictionary", () => {
		expect(lookup.hasWord("zzzznotadictionarywordzzzz")).toBe(false);
	});

	test.each(["Apple", "APPLE"])("normalizes case for %s", (word) => {
		expect(lookup.hasWord(word)).toBe(true);
	});

	test.each([" apple", "apple ", "\tapple\n"])(
		"trims whitespace from %j",
		(word) => {
			expect(lookup.hasWord(word)).toBe(true);
		},
	);

	test("normalizes case and surrounding whitespace together", () => {
		expect(lookup.hasWord("\t ApPlE \n")).toBe(true);
	});

	test.each(["", " \t\n", "12345", "apple!", "apple zebra"])(
		"returns false for non-dictionary input %j",
		(word) => {
			expect(lookup.hasWord(word)).toBe(false);
		},
	);

	test.each([null, undefined, false, 0])(
		"returns false for falsy runtime input %j",
		(word) => {
			expect(lookup.hasWord(word as unknown as string)).toBe(false);
		},
	);

	test.each([123, {}, ["apple"]])(
		"throws for truthy non-string runtime input %j",
		(word) => {
			expect(() => lookup.hasWord(word as unknown as string)).toThrow(
				TypeError,
			);
		},
	);

	test("does not consume a word after a successful lookup", () => {
		lookup.hasWord("apple");

		expect(lookup.hasWord("apple")).toBe(true);
	});
});
