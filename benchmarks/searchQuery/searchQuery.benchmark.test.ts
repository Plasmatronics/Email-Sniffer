import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { EmailGenerator } from "../../src/application/EmailGenerator";
import { DomainConfidenceScorer } from "../../src/domain/DomainConfidenceScorer";
import { DomainResultAndPatternAggregator } from "../../src/email-inference/DomainResultAndPatternAggregator";
import { EmailPatternInferrer } from "../../src/email-inference/EmailPatternInferrer";
import { InferredEmailConfidenceScorer } from "../../src/email-inference/InferredEmailConfidenceScorer";
import {
	CompanyWebsiteCollector,
	PdfSearchCollector,
} from "../../src/evidence/EmailEvidenceCollector";
import { SerperClient } from "../../src/integrations";
import { DocumentClamper } from "../../src/processing/DocumentClamper";
import { EmailExtractor } from "../../src/processing/EmailExtractor";
import { TextChunker } from "../../src/processing/TextChunker";
import { WebSearcher } from "../../src/search/WebSearcher";
import {
	HTMLParserStrategy,
	PDFParserStrategy,
} from "../../src/crawling/parsers";
import { WebsiteEmailCrawler } from "../../src/crawling/WebsiteEmailCrawler";
import { PlaywrightWebsiteFetcher } from "../../src/crawling/WebsiteFetcher";
import { MXRecordRetriever } from "../../src/verification/MXRecordRetriever";
import { SMTPVerifier } from "../../src/verification/SMTPVerifier";
import { goldenDataSet } from "./searchQuery.golden";
import { candidateQueryAddons } from "./candidateQueries";
import { loadEnv } from "../../src/config";
import {
	appendFileSync,
	existsSync,
	readFileSync,
	truncateSync,
} from "node:fs";
import { resolve } from "node:path";

const { fromEmail, ehloHostName, apiKey } = loadEnv();

interface GoldenEntry {
	firstName: string;
	lastName: string;
	goldenResults: string[];
}

interface BenchmarkCheckpoint {
	queryAddon: string;
	companyUrl: string;
	matched: boolean;
}

const logPath = resolve(__dirname, "benchmark.log");
const log = (message: string): void => {
	try {
		appendFileSync(logPath, `[${new Date().toISOString()}] ${message}\n`);
	} catch (err: unknown) {
		throw new Error(
			`Error logging benchmark result: ${err instanceof Error ? err.message : "An unknown error has occurred"}`,
			{ cause: err },
		);
	}
};

const checkpointPath = resolve(__dirname, "checkpoint.jsonl");
const saveCheckpoint = (
	queryAddon: string,
	companyUrl: string,
	matched: boolean,
): void => {
	try {
		appendFileSync(
			checkpointPath,
			`${JSON.stringify({ queryAddon, companyUrl, matched })}\n`,
		);
	} catch (err: unknown) {
		throw new Error(
			`Error saving checkpoint: ${err instanceof Error ? err.message : "An unknown error has occurred"}`,
			{ cause: err },
		);
	}
};

const hydrateCheckpointMap = (map: Record<string, boolean>): void => {
	if (!existsSync(checkpointPath)) return;

	const content = readFileSync(checkpointPath);
	const validBytes = content.lastIndexOf("\n") + 1;

	if (validBytes < content.length) {
		truncateSync(checkpointPath, validBytes);

		console.warn("Removed corrupted checkpoint line from end of file");
	}

	const lines = content
		.subarray(0, validBytes)
		.toString("utf-8")
		.split("\n")
		.filter(Boolean);

	for (const line of lines) {
		const checkpoint: BenchmarkCheckpoint = JSON.parse(line);

		const key = `${checkpoint.queryAddon}-${checkpoint.companyUrl}`;
		map[key] = checkpoint.matched;
	}
};

function createEmailGenerator(
	queryAddon: string,
	fetcher: PlaywrightWebsiteFetcher,
): EmailGenerator {
	const websiteEmailCrawler = new WebsiteEmailCrawler(
		[new HTMLParserStrategy(), new PDFParserStrategy()],
		new EmailExtractor(new TextChunker(), new DocumentClamper()),
		new EmailPatternInferrer(new TextChunker()),
		fetcher,
	);
	const mxRecordRetriever = new MXRecordRetriever();
	const domainConfidenceScorer = new DomainConfidenceScorer();
	const webSearcher = new WebSearcher(new SerperClient(apiKey!), {
		queryAddons: [queryAddon],
	});

	return new EmailGenerator(
		{
			mxRecordRetriever,
			domainConfidenceScorer,
			smtpVerifier: new SMTPVerifier(fromEmail, ehloHostName),
			companyWebsiteEmailEvidenceCollector: new CompanyWebsiteCollector(
				{ websiteCrawler: websiteEmailCrawler, domainConfidenceScorer },
				{ numPagesToCrawl: 20 },
			),
			pdfEmailEvidenceCollector: new PdfSearchCollector({
				websiteCrawler: websiteEmailCrawler,
				domainConfidenceScorer,
				webSearcher,
			}),
			domainResultAndPatternAggregator: new DomainResultAndPatternAggregator(
				mxRecordRetriever,
			),
			inferredEmailConfidenceScorer: new InferredEmailConfidenceScorer({
				passingScore: 75,
				weights: {
					smtpWeight: 35,
					domainWeight: 25,
					patternWeight: 40,
				},
			}),
		},
		{
			catchAllEmailLocalPart: "emailSnifferCatchAllTestingLocal",
			numPatternsToVerify: 5,
			numDomainsToVerify: 3,
		},
	);
}

describe("searchQuery benchmark", () => {
	const matchedByQuery = new Map<string, number>();
	const checkpointMap: Record<string, boolean> = {};
	let fetcher: PlaywrightWebsiteFetcher | undefined;

	beforeAll(async () => {
		try {
			hydrateCheckpointMap(checkpointMap);
			fetcher = await PlaywrightWebsiteFetcher.createFetcher({});
			log(
				`--------------------${new Date().toISOString()}--------------------`,
			);
		} catch (err: unknown) {
			throw new Error(
				`Error during test initialization: ${err instanceof Error ? err.message : "An unknown error has occurred"}`,
				{ cause: err },
			);
		}
	});

	describe.each(candidateQueryAddons)("query %s", (queryAddon) => {
		test.each([...goldenDataSet.entries()])(
			"runs EmailGenerator for %s",
			async (companyUrl: string, entry: GoldenEntry) => {
				if (!fetcher) throw new Error("Benchmark fetcher was not initialized");
				const key = `${queryAddon}-${companyUrl}`;
				if (key in checkpointMap) {
					if (checkpointMap[key]) {
						matchedByQuery.set(
							queryAddon,
							(matchedByQuery.get(queryAddon) ?? 0) + 1,
						);
					}

					return;
				}

				log(`Case Start: [${queryAddon}] [${companyUrl}]`);
				const generator = createEmailGenerator(queryAddon, fetcher);

				const result = await generator.inferEmail({
					firstName: entry.firstName,
					lastName: entry.lastName,
					companyUrl,
				});

				const matched =
					result.success &&
					entry.goldenResults.some(
						(email) => email.toLowerCase() === result.inferredEmail,
					);

				if (matched)
					matchedByQuery.set(
						queryAddon,
						(matchedByQuery.get(queryAddon) ?? 0) + 1,
					);

				log(
					[
						`Case Result: [${queryAddon}] [${companyUrl}]`,
						`  Result: ${matched ? "MATCH" : "MISS"}`,
						`  Expected: ${entry.goldenResults.join(", ")}`,
						`  Received: ${result.success ? result.inferredEmail : "N/A"}`,
						"",
					].join("\n"),
				);
				saveCheckpoint(queryAddon, companyUrl, matched);
				checkpointMap[key] = matched;

				expect(result).toBeDefined();
			},
			50_000,
		);

		afterAll(() => {
			if (fetcher)
				log(
					`##### Query Result: [${queryAddon}]: ${matchedByQuery.get(queryAddon) ?? 0}/${goldenDataSet.size} #####`,
				);
		});
	});

	afterAll(async () => {
		if (fetcher) {
			try {
				const rankedQueries = candidateQueryAddons
					.map((queryAddon) => ({
						queryAddon,
						matched: matchedByQuery.get(queryAddon) ?? 0,
					}))
					.sort((a, b) => b.matched - a.matched);

				rankedQueries.forEach(({ queryAddon, matched }, index) => {
					const message = `${index + 1}. searchQuery benchmark [${queryAddon}]: ${matched}/${goldenDataSet.size} golden tests matched`;
					log(message);
					console.info(message);
				});
			} finally {
				await fetcher.close();
			}
		}
	});
});
