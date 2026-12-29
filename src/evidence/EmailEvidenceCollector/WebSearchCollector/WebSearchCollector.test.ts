import { afterEach, describe, expect, test, vi } from "vitest";
import { EmailPattern, type PatternInference } from "../../../patterns";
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
import { VerificationResult, type DomainResult } from "../../../domain";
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

	const fetchResults = vi.spyOn(webSearcher, "fetchResults");
	const crawl = vi.spyOn(websiteCrawler, "crawl");

	return {
		collector: new WebSearchCollector(
			{
				webSearcher,
				websiteCrawler,
			},
			{ numPagesToSearch },
		),

		fetchResults,
		crawl,
	};
}

function inferredEmails(email = "alice@example.com"): PatternInference[] {
	return [{ email, pattern: EmailPattern.FirstName, patternEligible: true }];
}

function domainResult(
	domain = "example.com",
	domainConfidence = 90,
): DomainResult {
	return {
		domain,
		domainConfidence,
		source: COMPANY_URL,
		count: 1,
		mxRecords: [],
		catchAll: "unknown",
		verificationResult: VerificationResult.Pass,
	};
}

describe("WebSearchCollector", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	test("collects unscored evidence from a search result", async () => {
		const { collector, fetchResults, crawl } = createCollector();
		fetchResults.mockResolvedValue([searchResult]);
		crawl.mockResolvedValue({ [SEARCH_URL]: inferredEmails() });

		await expect(
			collector.collect({
				companyUrl: COMPANY_URL,
				rankedDomains: [domainResult()],
			}),
		).resolves.toEqual([
			{
				email: "alice@example.com",
				pattern: EmailPattern.FirstName,
				source: SEARCH_URL,
				patternEligible: true,
			},
		]);

		expect(fetchResults).toHaveBeenCalledWith('"@example.com"', 1);
		expect(crawl).toHaveBeenCalledWith(SEARCH_URL, {
			maxPages: 1,
			...DEFAULT_WEBSITE_FETCHER_CONFIG,
		});
	});

	test("passes multiple pages to search and collects evidence from all results", async () => {
		const { collector, fetchResults, crawl } = createCollector(3);
		const secondSearchResult = {
			...searchResult,
			link: SECOND_SEARCH_URL,
			position: 2,
		};
		fetchResults.mockResolvedValue([searchResult, secondSearchResult]);
		crawl
			.mockResolvedValueOnce({ [SEARCH_URL]: inferredEmails() })
			.mockResolvedValueOnce({
				[SECOND_SEARCH_URL]: inferredEmails("bob@example.com"),
			});

		await expect(
			collector.collect({
				companyUrl: COMPANY_URL,
				rankedDomains: [domainResult()],
			}),
		).resolves.toEqual([
			{
				email: "alice@example.com",
				pattern: EmailPattern.FirstName,
				source: SEARCH_URL,
				patternEligible: true,
			},
			{
				email: "bob@example.com",
				pattern: EmailPattern.FirstName,
				source: SECOND_SEARCH_URL,
				patternEligible: true,
			},
		]);

		expect(fetchResults).toHaveBeenCalledWith('"@example.com"', 3);
	});

	test.each(["example.com", "example.io", "example.co.uk", "mail.example.com"])(
		"preserves the valid domain suffix in the search query: %s",
		async (topChoiceDomain) => {
			const { collector, fetchResults } = createCollector();
			fetchResults.mockResolvedValue([]);

			await collector.collect({
				companyUrl: COMPANY_URL,
				rankedDomains: [domainResult(topChoiceDomain)],
			});

			expect(fetchResults).toHaveBeenCalledWith(`"@${topChoiceDomain}"`, 1);
		},
	);

	test("returns an empty list when search returns no results", async () => {
		const { collector, fetchResults, crawl } = createCollector();
		fetchResults.mockResolvedValue([]);

		await expect(
			collector.collect({ companyUrl: COMPANY_URL, rankedDomains: [] }),
		).resolves.toEqual([]);

		expect(crawl).not.toHaveBeenCalled();
	});

	test("returns no results and reports when the company URL is malformed", async () => {
		const { collector, fetchResults } = createCollector();
		const warn = vi.spyOn(logger, "warn").mockImplementation(() => logger);

		await expect(
			collector.collect({
				companyUrl: "not a company url",
				rankedDomains: [],
			}),
		).resolves.toEqual([]);

		expect(warn).toHaveBeenCalledWith(
			expect.objectContaining({ durationMs: expect.any(Number) }),
			"Unable to collect evidence because the company URL is malformed",
		);
		expect(fetchResults).not.toHaveBeenCalled();
	});

	test("searches the company domain when the ranked shortlist is empty", async () => {
		const { collector, fetchResults } = createCollector();
		fetchResults.mockResolvedValue([]);

		await expect(
			collector.collect({
				companyUrl: COMPANY_URL,
				rankedDomains: [],
			}),
		).resolves.toEqual([]);

		expect(fetchResults).toHaveBeenCalledWith('"example.com"', 1);
	});

	test("searches the first ranked domain without changing the supplied order", async () => {
		const { collector, fetchResults } = createCollector();
		fetchResults.mockResolvedValue([]);
		const domains = [
			domainResult("MAIL.OTHER.COM", 95),
			domainResult("example.com", 70),
		];
		await collector.collect({
			companyUrl: COMPANY_URL,
			rankedDomains: domains,
		});
		expect(fetchResults).toHaveBeenCalledWith('"@mail.other.com"', 1);
		expect(domains.map(({ domain }) => domain)).toEqual([
			"MAIL.OTHER.COM",
			"example.com",
		]);
	});

	test("retains emails from every shortlisted domain and excludes non-exact matches", async () => {
		const { collector, fetchResults, crawl } = createCollector();
		fetchResults.mockResolvedValue([searchResult]);
		const kept = [
			...inferredEmails("alice@EXAMPLE.COM"),
			...inferredEmails("bob@mail.other.com"),
			{
				email: "contact@example.com",
				pattern: EmailPattern.Unknown,
				patternEligible: false,
			},
		];
		crawl.mockResolvedValue({
			[SEARCH_URL]: [
				...kept,
				...inferredEmails("carol@external.com"),
				...inferredEmails("carol@sub.example.com"),
				...inferredEmails("carol@notexample.com"),
				...inferredEmails("carol@other.com"),
				...inferredEmails("invalid-email"),
			],
		});
		await expect(
			collector.collect({
				companyUrl: COMPANY_URL,
				rankedDomains: [
					domainResult("example.com", 95),
					domainResult("MAIL.OTHER.COM", 80),
				],
			}),
		).resolves.toEqual(kept.map((item) => ({ ...item, source: SEARCH_URL })));
	});

	test("returns no evidence when no extracted email matches the shortlist", async () => {
		const { collector, fetchResults, crawl } = createCollector();
		fetchResults.mockResolvedValue([searchResult]);
		crawl.mockResolvedValue({
			[SEARCH_URL]: inferredEmails("alice@external.com"),
		});
		await expect(
			collector.collect({
				companyUrl: COMPANY_URL,
				rankedDomains: [domainResult()],
			}),
		).resolves.toEqual([]);
	});

	test("keeps successful evidence when another result fails", async () => {
		const { collector, fetchResults, crawl } = createCollector();
		const failedUrl = "https://example.com/broken.pdf";
		fetchResults.mockResolvedValue([
			searchResult,
			{ ...searchResult, link: failedUrl, position: 2 },
		]);
		crawl
			.mockResolvedValueOnce({ [SEARCH_URL]: inferredEmails() })
			.mockRejectedValueOnce(new Error("crawl failed"));
		const warn = vi.spyOn(logger, "warn").mockImplementation(() => logger);

		await expect(
			collector.collect({ companyUrl: COMPANY_URL, rankedDomains: [] }),
		).resolves.toEqual([
			{
				email: "alice@example.com",
				pattern: EmailPattern.FirstName,
				source: SEARCH_URL,
				patternEligible: true,
			},
		]);

		expect(warn).toHaveBeenCalledWith(
			expect.objectContaining({ err: new Error("crawl failed") }),
			"Web search result crawl failed",
		);
	});

	test("retains external-domain evidence alongside company-domain emails when the shortlist is empty", async () => {
		const { collector, fetchResults, crawl } = createCollector();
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

		await expect(
			collector.collect({ companyUrl: COMPANY_URL, rankedDomains: [] }),
		).resolves.toEqual([
			{
				email: "invalid@external.com",
				pattern: EmailPattern.Unknown,
				source: SEARCH_URL,
				patternEligible: true,
			},
			{
				email: "alice@example.com",
				pattern: EmailPattern.FirstName,
				source: SEARCH_URL,
				patternEligible: true,
			},
		]);
	});
});
