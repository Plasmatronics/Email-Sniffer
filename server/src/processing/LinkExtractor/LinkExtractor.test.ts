import { describe, expect, test } from "vitest";
import { LinkExtractor } from "./LinkExtractor";

describe("LinkExtractor", () => {
	test("extracts an absolute HTTP link", () => {
		const extractor = new LinkExtractor();

		const links = extractor.extractLinks("Visit http://example.com/contact");

		expect(links).toEqual(["http://example.com/contact"]);
	});

	test("extracts an absolute HTTPS link", () => {
		const extractor = new LinkExtractor();

		const links = extractor.extractLinks("Visit https://example.com/contact");

		expect(links).toEqual(["https://example.com/contact"]);
	});

	test("adds HTTPS to a www link", () => {
		const extractor = new LinkExtractor();

		const links = extractor.extractLinks("Visit www.example.com/contact");

		expect(links).toEqual(["https://www.example.com/contact"]);
	});

	test("normalizes an OCR-obfuscated HTTPS scheme", () => {
		const extractor = new LinkExtractor();

		const links = extractor.extractLinks("Visit hxxps://example.com/contact");

		expect(links).toEqual(["https://example.com/contact"]);
	});

	test("removes sentence punctuation from a link", () => {
		const extractor = new LinkExtractor();

		const links = extractor.extractLinks("Visit https://example.com/contact.");

		expect(links).toEqual(["https://example.com/contact"]);
	});

	test("ignores a bare email address", () => {
		const extractor = new LinkExtractor();

		const links = extractor.extractLinks("Email jane@example.com");

		expect(links).toEqual([]);
	});

	test("preserves an explicit mailto link", () => {
		const extractor = new LinkExtractor();

		const links = extractor.extractLinks("Email mailto:jane@example.com");

		expect(links).toEqual(["mailto:jane@example.com"]);
	});

	test("ignores unsupported protocols", () => {
		const extractor = new LinkExtractor();

		const links = extractor.extractLinks("Use ftp://example.com/file");

		expect(links).toEqual([]);
	});

	test("deduplicates normalized links", () => {
		const extractor = new LinkExtractor();

		const links = extractor.extractLinks(
			"https://example.com https://example.com.",
		);

		expect(links).toEqual(["https://example.com/"]);
	});

	test("returns no links for empty text", () => {
		const extractor = new LinkExtractor();

		const links = extractor.extractLinks("");

		expect(links).toEqual([]);
	});
});
