import { slidingWindowPatternInferenceStrategyConfig } from "../../../config";
import { afterEach, describe, expect, test, vi } from "vitest";
import { EmailPattern, type PatternInference } from "../../../patterns";
import { DomainConfidenceScorer } from "../../../domain/DomainConfidenceScorer";
import { DocumentClamper } from "../../../processing/DocumentClamper";
import { EmailExtractor } from "../../../processing/EmailExtractor";
import { EmailPatternInferrer } from "../../../patterns/EmailPatternInferrer";
import { SlidingWindowPatternInferenceStrategy } from "../../../patterns/EmailPatternInferrer/patternInferenceStrategy";
import { TextChunker } from "../../../processing/TextChunker";
import { WebsiteEmailCrawler } from "../../../crawling/WebsiteEmailCrawler";
import {
	DEFAULT_WEBSITE_FETCHER_CONFIG,
	type WebsiteFetcher,
} from "../../../crawling/WebsiteFetcher";
import { CompanyWebsiteCollector } from "./CompanyWebsiteCollector";
import { logger } from "../../../infrastructure";
import {
	DictionaryLookup,
	CompromisePeopleFinder,
} from "../../../integrations";

const COMPANY_URL = "https://example.com";
const SOURCE_URL = "https://example.com/contact";

function createCollector() {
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
	const crawl = vi.spyOn(websiteCrawler, "crawl");

	return {
		collector: new CompanyWebsiteCollector(
			{
				websiteCrawler,
			},
			{ numPagesToCrawl: 3 },
		),
		crawl,
	};
}

describe("CompanyWebsiteCollector", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	test("retains unscored company and external-domain evidence", async () => {
		const { collector, crawl } = createCollector();
		const inferredResults: PatternInference[] = [
			{
				email: "alice@example.com",
				pattern: EmailPattern.FirstNameDotLastName,
				patternEligible: true,
			},
			{
				email: "privacy@external.com",
				pattern: EmailPattern.Unknown,
				patternEligible: false,
			},
		];
		crawl.mockResolvedValue({ [SOURCE_URL]: inferredResults });

		await expect(
			collector.collect({ companyUrl: COMPANY_URL }),
		).resolves.toEqual([
			{
				email: "alice@example.com",
				pattern: EmailPattern.FirstNameDotLastName,
				source: SOURCE_URL,
				patternEligible: true,
			},
			{
				email: "privacy@external.com",
				pattern: EmailPattern.Unknown,
				source: SOURCE_URL,
				patternEligible: false,
			},
		]);

		expect(crawl).toHaveBeenCalledWith(COMPANY_URL, {
			maxPages: 3,
			...DEFAULT_WEBSITE_FETCHER_CONFIG,
		});
	});

	test("returns no evidence when the crawler returns no pages", async () => {
		const { collector, crawl } = createCollector();
		crawl.mockResolvedValue({});

		await expect(
			collector.collect({ companyUrl: COMPANY_URL }),
		).resolves.toEqual([]);
	});

	test("returns no evidence and reports a malformed company URL", async () => {
		const { collector, crawl } = createCollector();
		const warn = vi.spyOn(logger, "warn").mockImplementation(() => logger);

		await expect(
			collector.collect({ companyUrl: "not a company url" }),
		).resolves.toEqual([]);

		expect(warn).toHaveBeenCalledWith(
			expect.objectContaining({ durationMs: expect.any(Number) }),
			"Unable to collect evidence because the company URL is malformed",
		);
		expect(crawl).not.toHaveBeenCalled();
	});
});
