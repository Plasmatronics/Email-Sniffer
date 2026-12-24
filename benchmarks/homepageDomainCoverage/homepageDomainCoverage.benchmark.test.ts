import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { resolve } from "node:path";
import {
	CompromisePeopleFinder,
	DEFAULT_WEBSITE_FETCHER_CONFIG,
	DictionaryLookup,
	DocumentClamper,
	EmailExtractor,
	EmailPatternInferrer,
	HTMLParserStrategy,
	LinkExtractor,
	OCRExtractionStrategy,
	PDFParserStrategy,
	PlaywrightWebsiteFetcher,
	SlidingWindowPatternInferenceStrategy,
	TesseractOCRClient,
	TextChunker,
	TextExtractionStrategy,
	WebsiteEmailCrawler,
} from "../../src";
import {
	loadEnv,
	ocrPdfExtractionStrategyConfig,
	slidingWindowPatternInferenceStrategyConfig,
} from "../../src/config";
import { extractDomain } from "../../src/utils";
import {
	GoldenEntry,
	goldenDataSet,
	hydrateCheckpointMap,
	log,
	saveCheckpoint,
} from "../setup";

interface CrawlResultSummary {
	companyUrl: string;
	maxPages: number;
	goldenDomains: string[];
	foundEmails: string[];
	goldenDomainFound: boolean;
	durationMs: number;
}

const logPath = resolve(__dirname, "benchmark.log");
const checkpointPath = resolve(__dirname, "checkpoint.jsonl");
const scrapeLimits = [7, 10];

describe("homepage domain coverage benchmark", () => {
	let fetcher: PlaywrightWebsiteFetcher | undefined;
	let crawler: WebsiteEmailCrawler | undefined;
	let ocrClient: TesseractOCRClient | undefined;
	const checkpointMap: Record<string, boolean> = {};
	const matchedByScrapeLimit = new Map<number, number>();

	const recordMatch = (maxPages: number, matched: boolean) => {
		if (matched) {
			matchedByScrapeLimit.set(
				maxPages,
				(matchedByScrapeLimit.get(maxPages) ?? 0) + 1,
			);
		}
	};

	beforeAll(async () => {
		try {
			hydrateCheckpointMap(checkpointMap, checkpointPath);
			fetcher = await PlaywrightWebsiteFetcher.createFetcher({});
			const linkExtractor = new LinkExtractor();
			ocrClient = await TesseractOCRClient.create({
				workerCap: 2,
				cachePath: loadEnv().tesseractCachePath,
			});
			const pdfParserStrategy = new PDFParserStrategy(
				new TextExtractionStrategy(linkExtractor),
				new OCRExtractionStrategy(
					ocrPdfExtractionStrategyConfig,
					ocrClient,
					linkExtractor,
				),
			);
			crawler = new WebsiteEmailCrawler(
				[new HTMLParserStrategy(), pdfParserStrategy],
				new EmailExtractor(new TextChunker(), new DocumentClamper()),
				new EmailPatternInferrer(new TextChunker(), [
					new SlidingWindowPatternInferenceStrategy(
						slidingWindowPatternInferenceStrategyConfig,
						new DictionaryLookup(),
						new CompromisePeopleFinder(),
					),
				]),
				fetcher,
			);
			log(
				`--------------------${new Date().toISOString()}--------------------`,
				logPath,
			);
		} catch (err: unknown) {
			throw new Error(
				`Error during test initialization: ${err instanceof Error ? err.message : "An unknown error has occurred"}`,
				{ cause: err },
			);
		}
	});

	describe.each(scrapeLimits)("with %d pages", (maxPages) => {
		test.each([...goldenDataSet.entries()])(
			"crawls the homepage for %s",
			async (companyUrl: string, entry: GoldenEntry) => {
				if (!crawler)
					throw new Error("Website email crawler was not initialized");

				const checkpointKey = `${maxPages}-${companyUrl}`;
				if (checkpointKey in checkpointMap) {
					recordMatch(maxPages, checkpointMap[checkpointKey]);
					return;
				}

				const startTime = Date.now();
				const crawlResults = await crawler.crawl(companyUrl, {
					...DEFAULT_WEBSITE_FETCHER_CONFIG,
					maxPages,
				});

				const foundEmails = Object.values(crawlResults).flatMap((emails) =>
					emails.map(({ email }) => email),
				);
				const foundDomains = [
					...new Set(
						foundEmails.map((email) => extractDomain(email)).filter(Boolean),
					),
				];
				const goldenDomains = [
					...new Set(
						entry.goldenResults
							.map((email) => extractDomain(email))
							.filter(Boolean),
					),
				];
				const goldenDomainFound = goldenDomains.some((domain) =>
					foundDomains.includes(domain),
				);
				const summary: CrawlResultSummary = {
					companyUrl,
					maxPages,
					goldenDomains,
					foundEmails,
					goldenDomainFound,
					durationMs: Date.now() - startTime,
				};

				recordMatch(maxPages, goldenDomainFound);
				log(
					[
						`Homepage Domain Result: [${companyUrl}] [maxPages=${maxPages}]`,
						`  Golden Domains: ${goldenDomains.join(", ") || "N/A"}`,
						`  Emails Domains: ${foundEmails.join(", ") || "N/A"}`,
						`  Golden Domain Found: ${goldenDomainFound ? "YES" : "NO"}`,
						`  Duration: ${summary.durationMs}ms`,
						"",
					].join("\n"),
					logPath,
				);
				saveCheckpoint(
					String(maxPages),
					companyUrl,
					goldenDomainFound,
					checkpointPath,
				);
				checkpointMap[checkpointKey] = goldenDomainFound;

				expect(crawlResults).toBeDefined();
			},
			100_000,
		);

		afterAll(() => {
			if (fetcher)
				log(
					`##### Homepage Domain Result: [maxPages=${maxPages}]: ${matchedByScrapeLimit.get(maxPages) ?? 0}/${goldenDataSet.size} golden domains found #####`,
					logPath,
				);
		});
	});

	afterAll(async () => {
		if (fetcher) {
			try {
				const rankedScrapeLimits = scrapeLimits
					.map((maxPages) => ({
						maxPages,
						matched: matchedByScrapeLimit.get(maxPages) ?? 0,
					}))
					.sort((a, b) => b.matched - a.matched);

				rankedScrapeLimits.forEach(({ maxPages, matched }, index) => {
					const message = `${index + 1}. homepageDomainCoverage [maxPages=${maxPages}]: ${matched}/${goldenDataSet.size} golden domains found`;
					log(message, logPath);
					console.info(message);
				});
			} finally {
				await fetcher.close();
				if (ocrClient) await ocrClient.shutdownScheduler();
			}
		}
	});
});
