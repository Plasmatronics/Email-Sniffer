import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
	companyWebsiteCollectionConfig,
	emailGeneratorConfig,
	inferredEmailConfidenceScorerConfig,
	webSearcherQueryAddons,
} from "../../config";
import { DomainConfidenceScorer } from "../../domain/DomainConfidenceScorer";
import { DomainResultAndPatternAggregator } from "../../email-inference/DomainResultAndPatternAggregator";
import { EmailPatternInferrer } from "../../email-inference/EmailPatternInferrer";
import { InferredEmailConfidenceScorer } from "../../email-inference/InferredEmailConfidenceScorer";
import {
	CompanyWebsiteCollector,
	WebSearchCollector,
} from "../../evidence/EmailEvidenceCollector";
import { SerperClient } from "../../integrations";
import { DocumentClamper } from "../../processing/DocumentClamper";
import { EmailExtractor } from "../../processing/EmailExtractor";
import { TextChunker } from "../../processing/TextChunker";
import { WebSearcher } from "../../search/WebSearcher";
import { MXRecordRetriever } from "../../verification/MXRecordRetriever";
import { SMTPVerifier } from "../../verification/SMTPVerifier";
import { HTMLParserStrategy, PDFParserStrategy } from "../../crawling/parsers";
import { WebsiteEmailCrawler } from "../../crawling/WebsiteEmailCrawler";
import { PlaywrightWebsiteFetcher } from "../../crawling/WebsiteFetcher/PlaywrightWebsiteFetcher";
import { EmailGenerator } from "./EmailGenerator";

const fromMailbox = process.env.FROM_MAILBOX;
const ehloHostName = process.env.SMTP_EHLO_HOSTNAME;
const apiKey = process.env.SERPER_API_KEY;
const smokeTestUrl = process.env.SMOKE_TEST_URL;
const smokeTestFirstName = process.env.SMOKE_TEST_FIRST_NAME;
const smokeTestLastName = process.env.SMOKE_TEST_LAST_NAME;
const smokeTestEnabled = Boolean(
	fromMailbox &&
	ehloHostName &&
	apiKey &&
	smokeTestUrl &&
	smokeTestFirstName &&
	smokeTestLastName,
);

describe.skipIf(!smokeTestEnabled)("EmailGenerator smoke test", () => {
	let websiteFetcher: PlaywrightWebsiteFetcher;

	beforeAll(async () => {
		websiteFetcher = await PlaywrightWebsiteFetcher.createFetcher({});
	});

	afterAll(async () => {
		if (websiteFetcher) await websiteFetcher.close();
	});

	test("returns a candidate for Steven Secreti at garnerhealth.com", async () => {
		const websiteCrawler = new WebsiteEmailCrawler(
			[new HTMLParserStrategy(), new PDFParserStrategy()],
			new EmailExtractor(new TextChunker(), new DocumentClamper()),
			new EmailPatternInferrer(new TextChunker()),
			websiteFetcher,
		);
		const domainConfidenceScorer = new DomainConfidenceScorer();
		const mxRecordRetriever = new MXRecordRetriever();
		const webSearcher = new WebSearcher(new SerperClient(apiKey!), {
			queryAddons: webSearcherQueryAddons,
		});

		const generator = new EmailGenerator(
			{
				companyWebsiteEmailEvidenceCollector: new CompanyWebsiteCollector(
					{
						websiteCrawler,
						domainConfidenceScorer,
					},
					companyWebsiteCollectionConfig,
				),
				webSearchEmailEvidenceCollector: new WebSearchCollector({
					websiteCrawler,
					domainConfidenceScorer,
					webSearcher,
				}),
				smtpVerifier: new SMTPVerifier(fromMailbox!, ehloHostName!),
				domainResultAndPatternAggregator: new DomainResultAndPatternAggregator(
					mxRecordRetriever,
				),
				mxRecordRetriever,
				domainConfidenceScorer,
				inferredEmailConfidenceScorer: new InferredEmailConfidenceScorer(
					inferredEmailConfidenceScorerConfig,
				),
			},
			emailGeneratorConfig,
		);

		const result = await generator.inferEmail({
			firstName: smokeTestFirstName!,
			lastName: smokeTestLastName!,
			companyUrl: smokeTestUrl!,
		});
		console.log({ result });

		expect(result.success).toBe(true);
	}, 100_000);
});
