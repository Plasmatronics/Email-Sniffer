import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { EmailGenerator } from "../src/application/EmailGenerator";
import { DomainConfidenceScorer } from "../src/domain/DomainConfidenceScorer";
import { DomainResultAndPatternAggregator } from "../src/email-inference/DomainResultAndPatternAggregator";
import { EmailPatternInferrer } from "../src/email-inference/EmailPatternInferrer";
import { InferredEmailConfidenceScorer } from "../src/email-inference/InferredEmailConfidenceScorer";
import {
	CompanyWebsiteCollector,
	PdfSearchCollector,
} from "../src/evidence/EmailEvidenceCollector";
import { SerperClient } from "../src/integrations";
import { DocumentClamper } from "../src/processing/DocumentClamper";
import { EmailExtractor } from "../src/processing/EmailExtractor";
import { TextChunker } from "../src/processing/TextChunker";
import { WebSearcher } from "../src/search/WebSearcher";
import { HTMLParserStrategy, PDFParserStrategy } from "../src/crawling/parsers";
import { WebsiteEmailCrawler } from "../src/crawling/WebsiteEmailCrawler";
import { PlaywrightWebsiteFetcher } from "../src/crawling/WebsiteFetcher";
import { MXRecordRetriever } from "../src/verification/MXRecordRetriever";
import { SMTPVerifier } from "../src/verification/SMTPVerifier";
import { goldenDataSet } from "./searchQuery.golden";
import { candidateQueryAddons } from "./candidateQueries";
import { loadEnv } from "../src/config";

const { fromEmail, ehloHostName, apiKey } = loadEnv();

interface GoldenEntry {
	firstName: string;
	lastName: string;
	goldenResults: string[];
}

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
	let fetcher: PlaywrightWebsiteFetcher | undefined;

	beforeAll(async () => {
		fetcher = await PlaywrightWebsiteFetcher.createFetcher({});
	});

	const cases: {
		queryAddon: string;
		companyUrl: string;
		entry: GoldenEntry;
	}[] = candidateQueryAddons.flatMap((queryAddon) =>
		[...goldenDataSet.entries()].map(([companyUrl, entry]) => ({
			queryAddon,
			companyUrl,
			entry,
		})),
	);

	test.each(cases)(
		"runs EmailGenerator for %s at %s",
		async ({ queryAddon, companyUrl, entry }) => {
			if (!fetcher) throw new Error("Benchmark fetcher was not initialized");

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

			expect(result).toBeDefined();
		},
		500_000,
	);

	afterAll(async () => {
		await fetcher?.close();
		for (const queryAddon of candidateQueryAddons)
			console.info(
				`searchQuery benchmark [${queryAddon}]: ${matchedByQuery.get(queryAddon) ?? 0}/${goldenDataSet.size} golden tests matched`,
			);
	});
});
