import { afterEach, describe, expect, test, vi } from "vitest";
import type { WebSearchClient } from "../../integrations";
import type { WebSearchResult } from "../../types";
import { WebSearcher } from "./WebSearcher";
import { logger } from "../../infrastructure";
import { webSearcherQueryAddons } from "../../config";

const pdfResult: WebSearchResult = {
	title: "Example annual report",
	link: "https://example.com/annual-report.pdf",
	position: 1,
};
const contactResult: WebSearchResult = {
	title: "Contact Example",
	link: "https://example.com/contact",
	position: 1,
};

describe("WebSearcher", () => {
	const search = vi.fn<WebSearchClient["search"]>();

	afterEach(() => {
		vi.restoreAllMocks();
		search.mockReset();
	});

	test("searches for PDF and contact results", async () => {
		search.mockResolvedValue([]);
		vi.spyOn(console, "error").mockImplementation(() => {});
		const searcher = new WebSearcher(
			{ search },
			{ queryAddons: webSearcherQueryAddons },
		);

		await expect(searcher.fetchResults("Example Company", 1)).resolves.toEqual(
			[],
		);

		expect(search.mock.calls).toEqual([
			["Example Company contact filetype:pdf", { numPages: 1 }],
			["Example Company contact", { numPages: 1 }],
		]);
	});

	test("passes a multi-page request to every search strategy", async () => {
		search.mockResolvedValue([]);
		const searcher = new WebSearcher(
			{ search },
			{ queryAddons: webSearcherQueryAddons },
		);

		await searcher.fetchResults("Example Company", 3);

		expect(search.mock.calls).toEqual([
			["Example Company contact filetype:pdf", { numPages: 3 }],
			["Example Company contact", { numPages: 3 }],
		]);
	});

	test("combines results from every successful query", async () => {
		search
			.mockResolvedValueOnce([pdfResult])
			.mockResolvedValueOnce([contactResult]);
		const searcher = new WebSearcher(
			{ search },
			{ queryAddons: webSearcherQueryAddons },
		);

		await expect(searcher.fetchResults("Example Company", 1)).resolves.toEqual([
			pdfResult,
			contactResult,
		]);
	});

	test("returns available results when one query fails", async () => {
		const searchError = new Error("Search request failed");
		search
			.mockRejectedValueOnce(searchError)
			.mockResolvedValueOnce([contactResult]);
		const warn = vi.spyOn(logger, "warn").mockImplementation(() => logger);
		const searcher = new WebSearcher(
			{ search },
			{ queryAddons: webSearcherQueryAddons },
		);

		await expect(searcher.fetchResults("Example Company", 1)).resolves.toEqual([
			contactResult,
		]);
		expect(warn).toHaveBeenCalledWith(
			{ err: searchError },
			"Search request failed",
		);
	});

	test("returns no results when every query fails", async () => {
		search.mockRejectedValue(new Error("Search request failed"));
		vi.spyOn(console, "error").mockImplementation(() => {});
		const searcher = new WebSearcher(
			{ search },
			{ queryAddons: webSearcherQueryAddons },
		);

		await expect(searcher.fetchResults("Example Company", 1)).resolves.toEqual(
			[],
		);
	});

	test("returns no results when successful queries return no results", async () => {
		search.mockResolvedValue([]);
		vi.spyOn(console, "error").mockImplementation(() => {});
		const searcher = new WebSearcher(
			{ search },
			{ queryAddons: webSearcherQueryAddons },
		);

		await expect(searcher.fetchResults("Example Company", 1)).resolves.toEqual(
			[],
		);
	});
});
