import { afterEach, describe, expect, test, vi } from "vitest";
import { EmailPattern, type PatternInference } from "../../../patterns";
import {
	DomainConfidenceScorer,
	VerificationResult,
} from "../../../domain/DomainConfidenceScorer";
import { DocumentClamper } from "../../../processing/DocumentClamper";
import { EmailExtractor } from "../../../processing/EmailExtractor";
import { EmailPatternInferrer } from "../../../patterns/EmailPatternInferrer";
import { SlidingWindowPatternInferenceStrategy } from "../../../patterns/EmailPatternInferrer/patternInferenceStrategy";
import { TextChunker } from "../../../processing/TextChunker";
import { WebSearcher } from "../../../search/WebSearcher";
import { WebsiteEmailCrawler } from "../../../crawling/WebsiteEmailCrawler";
import {
	DEFAULT_WEBSITE_FETCHER_CONFIG,
	type WebsiteFetcher,
} from "../../../crawling/WebsiteFetcher";
import type { WebSearchClient } from "../../../integrations";
import {
	DictionaryLookup,
	CompromisePeopleFinder,
} from "../../../integrations";
import type { WebSearchResult } from "../../../types";
import { WebSearchCollector } from "./WebSearchCollector";
import { logger } from "../../../infrastructure";
import {
	webSearcherQueryAddons,
	slidingWindowPatternInferenceStrategyConfig,
} from "../../../config";

const COMPANY_URL = "https://example.com";
const SEARCH_URL = "https://example.com/report.pdf";
const SECOND_SEARCH_URL = "https://example.com/contact.pdf";

const searchResult: WebSearchResult = {
	title: "Example report",
	link: SEARCH_URL,
	position: 1,
};

function createCollector(numPagesToSearch = 1) {
	const webSearchClient: WebSearchClient = { search: vi.fn() };
	const webSearcher = new WebSearcher(webSearchClient, {
		queryAddons: webSearcherQueryAddons,
	});
	const websiteCrawler = new WebsiteEmailCrawler(
		[],
		new EmailExtractor(new TextChunker(), new DocumentClamper()),
		new EmailPatternInferrer(new TextChunker(), [
			new SlidingWindowPatternInferenceStrategy(
				slidingWindowPatternInferenceStrategyConfig,
				new DictionaryLookup(),
				new CompromisePeopleFinder(),
			),
		]),
		{ fetch: vi.fn() } as WebsiteFetcher,
	);
	const domainConfidenceScorer = new DomainConfidenceScorer();

	const fetchResults = vi.spyOn(webSearcher, "fetchResults");
	const crawl = vi.spyOn(websiteCrawler, "crawl");
	const scoreObservation = vi.spyOn(domainConfidenceScorer, "scoreObservation");

	return {
		collector: new WebSearchCollector(
			{
				webSearcher,
				websiteCrawler,
				domainConfidenceScorer,
			},
			{ numPagesToSearch },
		),

		fetchResults,
		crawl,
		scoreObservation,
	};
}

function passingInference(email = "alice@example.com"): PatternInference[] {
	return [{ email, pattern: EmailPattern.FirstName, patternEligible: true }];
}

function passValidation(domain: string) {
	return {
		domainConfidence: 100,
		domain,
		verificationResult: VerificationResult.Pass,
	};
}

function failValidation(domain: string) {
	return {
		domainConfidence: 0,
		domain,
		verificationResult: VerificationResult.Fail,
	};
}

describe("WebSearchCollector", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	test("collects passing evidence from each search result", async () => {
		const { collector, fetchResults, crawl, scoreObservation } =
			createCollector();
		fetchResults.mockResolvedValue([searchResult]);
		crawl.mockResolvedValue({ [SEARCH_URL]: passingInference() });
		scoreObservation.mockReturnValue(passValidation("example.com"));

		await expect(
			collector.collect({
				companyUrl: COMPANY_URL,
				topChoiceDomain: "example.com",
			}),
		).resolves.toEqual([
			{
				email: "alice@example.com",
				pattern: EmailPattern.FirstName,
				source: SEARCH_URL,
				domainConfidence: 100,
				patternEligible: true,
			},
		]);

		expect(fetchResults).toHaveBeenCalledWith('"@example.com"', 1);
		expect(crawl).toHaveBeenCalledWith(SEARCH_URL, {
			maxPages: 1,
			...DEFAULT_WEBSITE_FETCHER_CONFIG,
		});
		expect(scoreObservation).toHaveBeenCalledWith(
			SEARCH_URL,
			"example.com",
			"example.com",
		);
	});

	test("passes multiple pages to search and collects evidence from all results", async () => {
		const { collector, fetchResults, crawl, scoreObservation } =
			createCollector(3);
		const secondSearchResult = {
			...searchResult,
			link: SECOND_SEARCH_URL,
			position: 2,
		};
		fetchResults.mockResolvedValue([searchResult, secondSearchResult]);
		crawl
			.mockResolvedValueOnce({ [SEARCH_URL]: passingInference() })
			.mockResolvedValueOnce({
				[SECOND_SEARCH_URL]: passingInference("bob@example.com"),
			});
		scoreObservation.mockReturnValue(passValidation("example.com"));

		await expect(
			collector.collect({
				companyUrl: COMPANY_URL,
				topChoiceDomain: "example.com",
			}),
		).resolves.toEqual([
			{
				email: "alice@example.com",
				pattern: EmailPattern.FirstName,
				source: SEARCH_URL,
				domainConfidence: 100,
				patternEligible: true,
			},
			{
				email: "bob@example.com",
				pattern: EmailPattern.FirstName,
				source: SECOND_SEARCH_URL,
				domainConfidence: 100,
				patternEligible: true,
			},
		]);

		expect(fetchResults).toHaveBeenCalledWith('"@example.com"', 3);
	});

	test.each(["example.com", "example.io", "example.co.uk"])(
		"preserves the valid domain suffix in the search query: %s",
		async (topChoiceDomain) => {
			const { collector, fetchResults } = createCollector();
			fetchResults.mockResolvedValue([]);

			await collector.collect({
				companyUrl: COMPANY_URL,
				topChoiceDomain,
			});

			expect(fetchResults).toHaveBeenCalledWith(`"@${topChoiceDomain}"`, 1);
		},
	);

	test("returns an empty list when search returns no results", async () => {
		const { collector, fetchResults, crawl } = createCollector();
		fetchResults.mockResolvedValue([]);

		await expect(
			collector.collect({ companyUrl: COMPANY_URL }),
		).resolves.toEqual([]);

		expect(crawl).not.toHaveBeenCalled();
	});

	test("returns no results and reports when both input domains are malformed", async () => {
		const { collector, fetchResults } = createCollector();
		const warn = vi.spyOn(logger, "warn").mockImplementation(() => logger);

		await expect(
			collector.collect({
				companyUrl: "not a company url",
				topChoiceDomain: "not a domain",
			}),
		).resolves.toEqual([]);

		expect(warn).toHaveBeenCalledWith(
			expect.objectContaining({ durationMs: expect.any(Number) }),
			"Unable to collect evidence because the company URL is malformed",
		);
		expect(fetchResults).not.toHaveBeenCalled();
	});

	test("reports a malformed top-choice domain and falls back to the company domain", async () => {
		const { collector, fetchResults } = createCollector();
		const warn = vi.spyOn(logger, "warn").mockImplementation(() => logger);
		fetchResults.mockResolvedValue([]);

		await expect(
			collector.collect({
				companyUrl: COMPANY_URL,
				topChoiceDomain: "not a domain",
			}),
		).resolves.toEqual([]);

		expect(warn).toHaveBeenCalled();
		expect(fetchResults).toHaveBeenCalledWith('"example.com"', 1);
	});

	test("keeps successful evidence when another result fails", async () => {
		const { collector, fetchResults, crawl, scoreObservation } =
			createCollector();
		const failedUrl = "https://example.com/broken.pdf";
		fetchResults.mockResolvedValue([
			searchResult,
			{ ...searchResult, link: failedUrl, position: 2 },
		]);
		crawl
			.mockResolvedValueOnce({ [SEARCH_URL]: passingInference() })
			.mockRejectedValueOnce(new Error("crawl failed"));
		scoreObservation.mockReturnValue(passValidation("example.com"));
		const warn = vi.spyOn(logger, "warn").mockImplementation(() => logger);

		await expect(
			collector.collect({ companyUrl: COMPANY_URL }),
		).resolves.toEqual([
			{
				email: "alice@example.com",
				pattern: EmailPattern.FirstName,
				source: SEARCH_URL,
				domainConfidence: 100,
				patternEligible: true,
			},
		]);

		expect(warn).toHaveBeenCalledWith(
			expect.objectContaining({ err: new Error("crawl failed") }),
			"Web search result crawl failed",
		);
	});

	test("continues after a non-passing email and collects later passing emails", async () => {
		const { collector, fetchResults, crawl, scoreObservation } =
			createCollector();
		const inferredResults: PatternInference[] = [
			{
				email: "invalid@external.com",
				pattern: EmailPattern.Unknown,
				patternEligible: true,
			},
			{
				email: "alice@example.com",
				pattern: EmailPattern.FirstName,
				patternEligible: true,
			},
		];
		fetchResults.mockResolvedValue([searchResult]);
		crawl.mockResolvedValue({ [SEARCH_URL]: inferredResults });
		scoreObservation.mockImplementation((_source, domain) =>
			domain === "example.com"
				? passValidation(domain)
				: failValidation(domain),
		);

		await expect(
			collector.collect({ companyUrl: COMPANY_URL }),
		).resolves.toEqual([
			{
				email: "alice@example.com",
				pattern: EmailPattern.FirstName,
				source: SEARCH_URL,
				domainConfidence: 100,
				patternEligible: true,
			},
		]);
	});
});
