import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
	companyWebsiteCollectionConfig,
	domainConfidenceScorerConfig,
	domainFinderConfig,
	inferredEmailConfidenceScorerConfig,
	ocrPdfExtractionStrategyConfig,
	smtpPatternFinderConfig,
	slidingWindowPatternInferenceStrategyConfig,
	webSearcherConfig,
	webSearcherQueryAddons,
} from "../../config";
import { DomainConfidenceScorer } from "../../domain/DomainConfidenceScorer";
import { DomainAndPatternAggregator } from "../../email-inference/DomainAndPatternAggregator";
import {
	EmailPatternInferrer,
	PatternFinder,
	SMTPPatternFinder,
	WebPatternFinder,
} from "../../patterns";
import { InferredEmailConfidenceScorer } from "../../email-inference/InferredEmailConfidenceScorer";
import {
	CompanyWebsiteCollector,
	WebSearchCollector,
} from "../../evidence/EmailEvidenceCollector";
import {
	CompromisePeopleFinder,
	DictionaryLookup,
	SerpClient,
	TesseractOCRClient,
} from "../../integrations";
import { DocumentClamper } from "../../processing/DocumentClamper";
import { EmailExtractor } from "../../processing/EmailExtractor";
import { TextChunker } from "../../processing/TextChunker";
import { SlidingWindowPatternInferenceStrategy } from "../../patterns/EmailPatternInferrer/patternInferenceStrategy";
import { WebSearcher } from "../../search/WebSearcher";
import { MXRecordRetriever } from "../../verification/MXRecordRetriever";
import { SMTPVerifier } from "../../verification/SMTPVerifier";
import {
	HTMLParserStrategy,
	OCRExtractionStrategy,
	PDFParserStrategy,
	TextExtractionStrategy,
} from "../../crawling/parsers";
import { WebsiteEmailCrawler } from "../../crawling/WebsiteEmailCrawler";
import { PlaywrightWebsiteFetcher } from "../../crawling/WebsiteFetcher/PlaywrightWebsiteFetcher";
import { EmailGenerator } from "./EmailGenerator";
import { DomainFinder } from "../../domain/DomainFinder";
import { LinkExtractor } from "../../processing";

const fromMailbox = process.env.FROM_MAILBOX;
const ehloHostName = process.env.SMTP_EHLO_HOSTNAME;
const apiKey = process.env.SERP_API_KEY;
const smokeTestUrl = process.env.SMOKE_TEST_URL;
const smokeTestFirstName = process.env.SMOKE_TEST_FIRST_NAME;
const smokeTestLastName = process.env.SMOKE_TEST_LAST_NAME;
const tesseractCachePath = process.env.TESSERACT_CACHE_PATH;
const smokeTestEnabled = Boolean(
	fromMailbox &&
	ehloHostName &&
	apiKey &&
	smokeTestUrl &&
	smokeTestFirstName &&
	smokeTestLastName &&
	tesseractCachePath,
);

describe.skipIf(!smokeTestEnabled)("EmailGenerator smoke test", () => {
	let websiteFetcher: PlaywrightWebsiteFetcher;
	let ocrClient: TesseractOCRClient;

	beforeAll(async () => {
		websiteFetcher = await PlaywrightWebsiteFetcher.createFetcher({});
		ocrClient = await TesseractOCRClient.create({
			workerCap: 2,
			cachePath: tesseractCachePath!,
		});
	});

	afterAll(async () => {
		if (websiteFetcher) await websiteFetcher.close();
		if (ocrClient) await ocrClient.shutdownScheduler();
	});

	test("EmailGenerator Integration Test", async () => {
		const linkExtractor = new LinkExtractor();
		const ocrPdfExtractionStrategy = new OCRExtractionStrategy(
			ocrPdfExtractionStrategyConfig,
			ocrClient,
			linkExtractor,
		);
		const textPdfExtractionStrategy = new TextExtractionStrategy(linkExtractor);

		const websiteCrawler = new WebsiteEmailCrawler(
			[
				new HTMLParserStrategy(),
				new PDFParserStrategy(
					textPdfExtractionStrategy,
					ocrPdfExtractionStrategy,
				),
			],
			new EmailExtractor(new TextChunker(), new DocumentClamper()),
			new EmailPatternInferrer(new TextChunker(), [
				new SlidingWindowPatternInferenceStrategy(
					slidingWindowPatternInferenceStrategyConfig,
					new DictionaryLookup(),
					new CompromisePeopleFinder(),
				),
			]),
			websiteFetcher,
		);
		const domainConfidenceScorer = new DomainConfidenceScorer(
			domainConfidenceScorerConfig,
		);
		const mxRecordRetriever = new MXRecordRetriever();
		const webSearcher = new WebSearcher(new SerpClient(apiKey!), {
			queryAddons: webSearcherQueryAddons,
		});

		const companyWebsiteEmailEvidenceCollector = new CompanyWebsiteCollector(
			{
				websiteCrawler,
			},
			companyWebsiteCollectionConfig,
		);
		const webSearchEmailEvidenceCollector = new WebSearchCollector(
			{
				websiteCrawler,
				webSearcher,
			},
			webSearcherConfig,
		);
		const domainResultAndPatternAggregator = new DomainAndPatternAggregator();
		const smtpVerifier = new SMTPVerifier(fromMailbox!, ehloHostName!);
		const inferredEmailConfidenceScorer = new InferredEmailConfidenceScorer(
			inferredEmailConfidenceScorerConfig,
		);
		const domainFinder = new DomainFinder(
			companyWebsiteEmailEvidenceCollector,
			domainResultAndPatternAggregator,
			webSearchEmailEvidenceCollector,
			mxRecordRetriever,
			domainConfidenceScorer,
			domainFinderConfig,
		);
		const patternFinder = new PatternFinder(
			new SMTPPatternFinder(
				smtpVerifier,
				inferredEmailConfidenceScorer,
				smtpPatternFinderConfig,
			),
			new WebPatternFinder(
				webSearchEmailEvidenceCollector,
				domainResultAndPatternAggregator,
				smtpVerifier,
				inferredEmailConfidenceScorer,
			),
		);

		const generator = new EmailGenerator(domainFinder, patternFinder);

		const result = await generator.inferEmail({
			firstName: smokeTestFirstName!,
			lastName: smokeTestLastName!,
			companyUrl: smokeTestUrl!,
		});

		expect(result.success).toBe(true);
	}, 250_000);
});
