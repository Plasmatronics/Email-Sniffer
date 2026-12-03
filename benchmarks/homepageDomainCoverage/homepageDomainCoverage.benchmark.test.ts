import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { resolve } from "node:path";
import {
	DEFAULT_WEBSITE_FETCHER_CONFIG,
	DocumentClamper,
	EmailExtractor,
	EmailPatternInferrer,
	HTMLParserStrategy,
	PDFParserStrategy,
	PlaywrightWebsiteFetcher,
	TextChunker,
	WebsiteEmailCrawler,
} from "../../src";
import { companyWebsiteCollectionConfig } from "../../src/config";
import { extractDomain } from "../../src/utils";
import { goldenDataSet, GoldenEntry, log } from "../setup";

interface CrawlResultSummary {
	companyUrl: string;
	goldenDomains: string[];
	foundEmails: string[];
	goldenDomainFound: boolean;
	durationMs: number;
}

const logPath = resolve(__dirname, "benchmark.log");

describe("homepage domain coverage benchmark", () => {
	let fetcher: PlaywrightWebsiteFetcher | undefined;
	let crawler: WebsiteEmailCrawler | undefined;
	const summaries: CrawlResultSummary[] = [];

	beforeAll(async () => {
		fetcher = await PlaywrightWebsiteFetcher.createFetcher({});
		crawler = new WebsiteEmailCrawler(
			[new HTMLParserStrategy(), new PDFParserStrategy()],
			new EmailExtractor(new TextChunker(), new DocumentClamper()),
			new EmailPatternInferrer(new TextChunker()),
			fetcher,
		);
	});

	test.each([...goldenDataSet.entries()])(
		"crawls the homepage for %s",
		async (companyUrl: string, entry: GoldenEntry) => {
			if (!crawler)
				throw new Error("Website email crawler was not initialized");

			const startTime = Date.now();
			const crawlResults = await crawler.crawl(companyUrl, {
				...DEFAULT_WEBSITE_FETCHER_CONFIG,
				maxPages: companyWebsiteCollectionConfig.numPagesToCrawl,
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
				goldenDomains,
				foundEmails,
				goldenDomainFound,
				durationMs: Date.now() - startTime,
			};

			summaries.push(summary);
			log(
				[
					`Homepage Domain Result: [${companyUrl}]`,
					`  Golden Domains: ${goldenDomains.join(", ") || "N/A"}`,
					`  Emails Domains: ${foundEmails.join(", ") || "N/A"}`,
					`  Golden Domain Found: ${goldenDomainFound ? "YES" : "NO"}`,
					`  Duration: ${summary.durationMs}ms`,
					"",
				].join("\n"),
				logPath,
			);

			expect(crawlResults).toBeDefined();
		},
		100_000,
	);

	afterAll(async () => {
		const successfulCrawls = summaries.filter(
			({ goldenDomainFound }) => goldenDomainFound,
		).length;

		log(
			[
				"Homepage Domain Coverage Summary",
				`  Golden Domain Found: ${successfulCrawls}/${summaries.length}`,
				`  Coverage: ${summaries.length ? ((successfulCrawls / summaries.length) * 100).toFixed(2) : "0.00"}%`,
			].join("\n"),
			logPath,
		);

		await fetcher?.close();
	});
});
