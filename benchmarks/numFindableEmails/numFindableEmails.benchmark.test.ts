import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { resolve } from "node:path";
import {
	DEFAULT_WEBSITE_FETCHER_CONFIG,
	DocumentClamper,
	EmailExtractor,
	EmailPattern,
	EmailPatternInferrer,
	generateEmailLocalPartMap,
	HTMLParserStrategy,
	PDFParserStrategy,
	PlaywrightWebsiteFetcher,
	SerpClient,
	TextChunker,
	WebSearcher,
	WebSearchResult,
	WebsiteEmailCrawler,
} from "../../src";
import {
	loadEnv,
	webSearcherConfig,
	webSearcherQueryAddons,
} from "../../src/config";
import { extractDomain, extractLocalPart } from "../../src/utils";
import {
	goldenDataSet,
	GoldenEntry,
	hydrateCheckpointMap,
	log,
	saveCheckpoint,
} from "../setup";

const logPath = resolve(__dirname, "benchmark.log");
const checkpointPath = resolve(__dirname, "checkpoint.jsonl");
const checkpointParam = "numFindableEmails";

describe("numFindableEmails benchmark", () => {
	let fetcher: PlaywrightWebsiteFetcher | undefined;
	let webSearcher: WebSearcher | undefined;
	let findableCases = 0;
	const checkpointMap: Record<string, boolean> = {};

	beforeAll(async () => {
		hydrateCheckpointMap(checkpointMap, checkpointPath);
		const { apiKey } = loadEnv();
		if (!apiKey) throw new Error("SERP_API_KEY is required");

		fetcher = await PlaywrightWebsiteFetcher.createFetcher({});
		webSearcher = new WebSearcher(new SerpClient(apiKey), {
			queryAddons: webSearcherQueryAddons,
		});
		log(
			`--------------------${new Date().toISOString()}--------------------`,
			logPath,
		);
	});

	test.each([...goldenDataSet.entries()])(
		"finds emails for %s",
		async (companyUrl: string, entry: GoldenEntry) => {
			if (!fetcher || !webSearcher)
				throw new Error("numFindableEmails dependencies were not initialized");

			const checkpointKey = `${checkpointParam}-${companyUrl}`;
			if (checkpointKey in checkpointMap) {
				if (checkpointMap[checkpointKey]) findableCases++;
				return;
			}

			const goldenPatterns = new Set(
				entry.goldenResults.flatMap((email) =>
					retrieveCorrectPattern(email, entry.firstName, entry.lastName),
				),
			);
			const goldenDomain = extractDomain(entry.goldenResults[0] ?? "");
			if (!goldenDomain)
				throw new Error(`Could not extract a domain from ${companyUrl}`);

			//assume we have already found domain, since we can do so in almost every case
			const baseSearchQuery = `"@${goldenDomain}"`;
			log(
				`Case Start: [${companyUrl}] [baseSearchQuery=${baseSearchQuery}]`,
				logPath,
			);

			const searchResults = await webSearcher.fetchResults(
				baseSearchQuery,
				webSearcherConfig.numPagesToSearch,
			);
			const crawler = new WebsiteEmailCrawler(
				[new HTMLParserStrategy(), new PDFParserStrategy()],
				new EmailExtractor(new TextChunker(), new DocumentClamper()),
				new EmailPatternInferrer(new TextChunker()),
				fetcher,
			);

			const foundEmails: Array<{
				email: string;
				pattern: EmailPattern;
				source: string;
			}> = [];

			for (const { link } of deduplicateLinks(searchResults)) {
				const crawlResults = await crawler.crawl(link, {
					maxPages: 1,
					...DEFAULT_WEBSITE_FETCHER_CONFIG,
				});
				for (const [source, inferences] of Object.entries(crawlResults)) {
					for (const { email, pattern } of inferences) {
						if (extractDomain(email) !== goldenDomain) continue;
						foundEmails.push({ email, pattern, source });
					}
				}
			}

			const findable = foundEmails.some(({ pattern }) =>
				goldenPatterns.has(pattern),
			);
			if (findable) findableCases++;

			log(
				[
					`Case Result: [${companyUrl}]`,
					`  Golden patterns: ${[...goldenPatterns].join(", ") || "N/A"}`,
					`  Findable: ${findable ? "YES" : "NO"}`,
					`  Emails found: ${foundEmails.length}`,
					`  Found emails: ${JSON.stringify(foundEmails.map((found) => found.email))}`,
					"",
				].join("\n"),
				logPath,
			);
			saveCheckpoint(checkpointParam, companyUrl, findable, checkpointPath);
			checkpointMap[checkpointKey] = findable;

			expect(foundEmails).toBeDefined();
		},
		200_000,
	);

	afterAll(async () => {
		const percentage = (findableCases / goldenDataSet.size) * 100;
		const message = [
			"##### numFindableEmails Summary #####",
			`  Findable golden datasets: ${findableCases}/${goldenDataSet.size}`,
			`  Percentage findable: ${percentage.toFixed(2)}%`,
			"",
		].join("\n");
		log(message, logPath);
		console.info(message);
		if (fetcher) await fetcher.close();
	});
});

const retrieveCorrectPattern = (
	email: string,
	firstName: string,
	lastName: string,
): EmailPattern | undefined => {
	const localPart = extractLocalPart(email).toLowerCase();
	if (!localPart) return undefined;

	for (const [pattern, emailGenerator] of Object.entries(
		generateEmailLocalPartMap,
	)) {
		const generatedEmail = emailGenerator(firstName, lastName);
		if (generatedEmail.toLowerCase() === localPart.toLowerCase())
			return pattern as EmailPattern;
	}

	return undefined;
};

const deduplicateLinks = (results: WebSearchResult[]): WebSearchResult[] => {
	return [...new Map(results.map((result) => [result.link, result])).values()];
};
