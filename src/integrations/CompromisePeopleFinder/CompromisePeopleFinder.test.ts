import { describe, expect, test } from "vitest";
import { CompromisePeopleFinder } from "./CompromisePeopleFinder";

describe("CompromisePeopleFinder", () => {
	const finder = new CompromisePeopleFinder();

	describe("findPeople", () => {
		test.each([
			{
				scenario: "staff contact beside an email",
				text: "Alice Brown alice.brown@example.com",
				expected: ["alice brown"],
			},
			{
				scenario: "name following an email",
				text: "john.smith@example.com John Smith",
				expected: ["john smith"],
			},
			{
				scenario: "staff biography",
				text: "Sarah Johnson leads our engineering team.",
				expected: ["sarah johnson"],
			},
			{
				scenario: "email signature",
				text: "Best regards,\nDavid Wilson\nSales Director\ndavid.wilson@example.com",
				expected: ["david wilson"],
			},
			{
				scenario: "press contact",
				text: "For media inquiries, contact Emily Davis at emily.davis@example.com.",
				expected: ["emily davis"],
			},
			{
				scenario: "search result snippet",
				text: "Michael Johnson - Chief Executive Officer at Acme. View Michael's profile.",
				expected: ["michael johnson", "michael"],
			},
			{
				scenario: "two contacts in a sentence",
				text: "Contact Alice Brown or John Smith for assistance.",
				expected: ["alice brown", "john smith"],
			},
			{
				scenario: "staff directory rows",
				text: "Alice Brown | Engineering | alice.brown@example.com\nJohn Smith | Sales | john.smith@example.com",
				expected: ["alice brown", "john smith"],
			},
			{
				scenario: "article byline",
				text: "Written by Robert Miller. Published on December 12.",
				expected: ["robert miller"],
			},
			{
				scenario: "meeting announcement",
				text: "Our speaker Jessica Taylor will discuss product development.",
				expected: ["jessica taylor"],
			},
			{
				scenario: "apostrophe in surname",
				text: "Contact Patrick O'Connor at patrick.oconnor@example.com.",
				expected: ["patrick o'connor"],
			},
			{
				scenario: "hyphenated surname",
				text: "Contact Sarah Smith-Jones for details.",
				expected: ["sarah smith-jones"],
			},
			{
				scenario: "accented name",
				text: "Contact José García at jose.garcia@example.com.",
				expected: ["josé garcía"],
			},
			{
				scenario: "uppercase PDF contact",
				text: "CONTACT: JOHN SMITH\nEMAIL: john.smith@example.com",
				expected: ["john smith"],
			},
			{
				scenario: "lowercase scraped contact",
				text: "Contact alice brown at alice.brown@example.com.",
				expected: ["alice brown"],
			},
			{ scenario: "empty input", text: "", expected: [] },
			{ scenario: "whitespace-only input", text: " \t\n", expected: [] },
			{
				scenario: "generic contact mailbox",
				text: "Contact our sales team at sales@example.com.",
				expected: [],
			},
			{
				scenario: "navigation text",
				text: "Home | About Us | Services | Careers | Contact",
				expected: [],
			},
			{
				scenario: "company and location without a person",
				text: "Microsoft has offices in London and Seattle.",
				expected: [],
			},
			{
				scenario: "email address without a written name",
				text: "alice.brown@example.com",
				expected: [],
			},
		])("extracts people from $scenario", ({ text, expected }) => {
			expect(finder.findPeople(text)).toEqual(expected);
		});
	});

	describe("includesPerson", () => {
		test.each([
			{
				first: "jose",
				last: "garcia",
				text: "Contact José García.",
				expected: true,
			},
			{
				first: "patrick",
				last: "oconnor",
				text: "Contact Patrick O'Connor.",
				expected: true,
			},
			{
				first: "sarah",
				last: "smithjones",
				text: "Contact Sarah Smith-Jones.",
				expected: true,
			},
			{
				first: "José",
				last: "García",
				text: "Contact Jose Garcia.",
				expected: true,
			},
			{
				first: "patrick",
				last: "connor",
				text: "Contact Patrick O'Connor.",
				expected: false,
			},
			{
				first: "123",
				last: "Brown",
				text: "Contact Alice Brown.",
				expected: false,
			},
			{
				first: "Alice",
				last: "!!!",
				text: "Contact Alice Brown.",
				expected: false,
			},
		])(
			"compares normalized names: $first $last in $text",
			({ first, last, text, expected }) => {
				expect(finder.includesPerson(first, last, text)).toBe(expected);
			},
		);

		test("matches a full name regardless of case", () => {
			expect(
				finder.includesPerson("ALICE", "BROWN", "Contact Alice Brown."),
			).toBe(true);
		});

		test.fails("matches a full name containing a middle initial", () => {
			expect(
				finder.includesPerson("John", "Smith", "Contact John A. Smith."),
			).toBe(true);
		});

		test("rejects a different person sharing only the first name", () => {
			expect(
				finder.includesPerson("Alice", "Brown", "Contact Alice Johnson."),
			).toBe(false);
		});

		test("rejects a different person sharing only the surname", () => {
			expect(
				finder.includesPerson("Alice", "Brown", "Contact David Brown."),
			).toBe(false);
		});

		test("does not combine names from different people", () => {
			expect(
				finder.includesPerson(
					"Alice",
					"Brown",
					"Contact Alice Johnson or David Brown.",
				),
			).toBe(false);
		});

		test("returns false when no person is present", () => {
			expect(
				finder.includesPerson("Alice", "Brown", "Contact sales@example.com."),
			).toBe(false);
		});
	});
});
