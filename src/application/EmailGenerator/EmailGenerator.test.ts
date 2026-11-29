import { describe, expect, test, vi } from "vitest";
import { DomainConfidenceScorer } from "../../domain/DomainConfidenceScorer";
import { DomainResultAndPatternAggregator } from "../../email-inference/DomainResultAndPatternAggregator";
import { DocumentClamper } from "../../processing/DocumentClamper";
import { EmailExtractor } from "../../processing/EmailExtractor";
import {
	CompanyWebsiteCollector,
	PdfSearchCollector,
} from "../../evidence/EmailEvidenceCollector";
import { EmailPattern } from "../../shared";
import { EmailPatternInferrer } from "../../email-inference/EmailPatternInferrer";
import { InferredEmailConfidenceScorer } from "../../email-inference/InferredEmailConfidenceScorer";
import { MXRecordRetriever } from "../../verification/MXRecordRetriever";
import { SMTPVerifier } from "../../verification/SMTPVerifier";
import { TextChunker } from "../../processing/TextChunker";
import { WebsiteEmailCrawler } from "../../crawling/WebsiteEmailCrawler";
import type { WebsiteFetcher } from "../../crawling/WebsiteFetcher";
import { validateEmail } from "../../utils";
import { EmailGenerator } from "./EmailGenerator";
import { WebSearcher } from "../../search/WebSearcher";
import { SerperClient } from "../../integrations";
import { webSearcherQueryAddons } from "../../config";

const COMPANY_URL = "https://example.com";
const INFERRED_EMAIL_SCORER_CONFIG = {
	passingScore: 1,
	weights: {
		domainWeight: 0,
		patternWeight: 0,
		smtpWeight: 1,
	},
};

function createGenerator() {
	const mxRecordRetriever = new MXRecordRetriever();
	const websiteEmailCrawler = new WebsiteEmailCrawler(
		[],
		new EmailExtractor(new TextChunker(), new DocumentClamper()),
		new EmailPatternInferrer(new TextChunker()),
		{ fetch: vi.fn() } as WebsiteFetcher,
	);
	const domainConfidenceScorer = new DomainConfidenceScorer();
	const smtpVerifier = new SMTPVerifier(
		"verification@example.com",
		"test.example",
	);
	const webSearcher = new WebSearcher(
		new SerperClient(process.env.SERPER_API_KEY!),
		{ queryAddons: webSearcherQueryAddons },
	);
	vi.spyOn(webSearcher, "fetchResults").mockResolvedValue([]);
	const companyWebsiteEmailEvidenceCollector = new CompanyWebsiteCollector(
		{
			websiteCrawler: websiteEmailCrawler,
			domainConfidenceScorer,
		},
		{ numPagesToCrawl: 20 },
	);
	const pdfEmailEvidenceCollector = new PdfSearchCollector({
		websiteCrawler: websiteEmailCrawler,
		domainConfidenceScorer,
		webSearcher,
	});
	const domainResultAndPatternAggregator = new DomainResultAndPatternAggregator(
		mxRecordRetriever,
	);
	const inferredEmailConfidenceScorer = new InferredEmailConfidenceScorer(
		INFERRED_EMAIL_SCORER_CONFIG,
	);
	vi.spyOn(inferredEmailConfidenceScorer, "scoreCandidates").mockImplementation(
		(candidates) =>
			candidates
				.filter(
					(candidate) => candidate.smtpVerificationResult.status === "accepted",
				)
				.map((candidate) => ({
					success: true,
					confidence: candidate.domainConfidence,
					catchAll:
						candidate.catchAll === "conflicting"
							? "unknown"
							: candidate.catchAll,
					pattern: candidate.pattern,
					inferredEmail: candidate.email,
				})),
	);

	const verify = vi
		.spyOn(smtpVerifier, "verify")
		.mockImplementation(async (email) => {
			if (!validateEmail(email)) {
				return {
					status: "error",
					message: `${email} is not a valid email`,
				};
			}

			if (email.startsWith("emailSnifferCatchAllTestingLocal")) {
				return {
					status: "rejected",
					code: 550,
					message: "mailbox unavailable",
				};
			}

			return {
				status: "accepted",
				code: 250,
				message: "mailbox accepted",
			};
		});

	return {
		generator: new EmailGenerator(
			{
				mxRecordRetriever,
				domainConfidenceScorer,
				smtpVerifier,
				companyWebsiteEmailEvidenceCollector,
				pdfEmailEvidenceCollector,
				domainResultAndPatternAggregator,
				inferredEmailConfidenceScorer,
			},
			{
				catchAllEmailLocalPart: "emailSnifferCatchAllTestingLocal",
				numPatternsToVerify: 5,
				numDomainsToVerify: 5,
			},
		),
		mxRecordRetriever,
		websiteEmailCrawler,
		verify,
	};
}

describe("EmailGenerator", () => {
	test("returns the accepted candidate generated from a crawled pattern", async () => {
		const { generator, mxRecordRetriever, websiteEmailCrawler } =
			createGenerator();
		vi.spyOn(mxRecordRetriever, "findMXRecords").mockResolvedValue([
			"mx.example.com",
		]);
		vi.spyOn(websiteEmailCrawler, "crawl").mockResolvedValue({
			[`${COMPANY_URL}/contact`]: [
				{
					email: "alice.smith@example.com",
					pattern: EmailPattern.FirstNameDotLastName,
					patternEligible: true,
				},
			],
		});

		await expect(
			generator.inferEmail({
				firstName: "alice",
				lastName: "smith",
				companyUrl: COMPANY_URL,
			}),
		).resolves.toMatchObject({
			success: true,
			pattern: EmailPattern.FirstNameDotLastName,
			inferredEmail: "alice.smith@example.com",
		});
	});

	test("shares one MX lookup for concurrent emails from the same domain", async () => {
		const { generator, mxRecordRetriever, websiteEmailCrawler } =
			createGenerator();
		const findMXRecords = vi
			.spyOn(mxRecordRetriever, "findMXRecords")
			.mockImplementation(async (mailTo) =>
				mailTo === COMPANY_URL ? [] : ["mx.example2.com"],
			);
		vi.spyOn(websiteEmailCrawler, "crawl").mockResolvedValue({
			[`${COMPANY_URL}/contact`]: [
				{
					email: "alice.smith@example2.com",
					pattern: EmailPattern.FirstNameDotLastName,
					patternEligible: true,
				},
				{
					email: "alice_smith@example2.com",
					pattern: EmailPattern.FirstNameUnderscoreLastName,
					patternEligible: true,
				},
			],
		});

		await generator.inferEmail({
			firstName: "alice",
			lastName: "smith",
			companyUrl: COMPANY_URL,
		});

		expect(
			findMXRecords.mock.calls.filter(([email]) => email === "example2.com"),
		).toHaveLength(1);
	});

	test("does not count unknown patterns when selecting a pattern", async () => {
		const { generator, mxRecordRetriever, websiteEmailCrawler } =
			createGenerator();
		vi.spyOn(mxRecordRetriever, "findMXRecords").mockResolvedValue([
			"mx.example.com",
		]);
		vi.spyOn(websiteEmailCrawler, "crawl").mockResolvedValue({
			[`${COMPANY_URL}/privacy`]: [
				{
					email: "privacy@example.com",
					pattern: EmailPattern.Unknown,
					patternEligible: false,
				},
				{
					email: "privacy2@example.com",
					pattern: EmailPattern.Unknown,
					patternEligible: false,
				},
			],
			[`${COMPANY_URL}/contact`]: [
				{
					email: "alice.smith@example.com",
					pattern: EmailPattern.FirstNameDotLastName,
					patternEligible: true,
				},
			],
		});

		await expect(
			generator.inferEmail({
				firstName: "alice",
				lastName: "smith",
				companyUrl: COMPANY_URL,
			}),
		).resolves.toMatchObject({
			success: true,
			pattern: EmailPattern.FirstNameDotLastName,
		});
	});
});
