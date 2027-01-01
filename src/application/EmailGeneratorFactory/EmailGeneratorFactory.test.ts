import { describe, expect, test, vi, afterEach } from "vitest";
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
	Configurables,
} from "../../config";
import { TesseractOCRClient } from "../../integrations";
import { PlaywrightWebsiteFetcher } from "../../crawling";
import { EmailGeneratorFactory } from "./EmailGeneratorFactory";

const fromMailbox = process.env.FROM_MAILBOX;
const ehloHostName = process.env.SMTP_EHLO_HOSTNAME;
const apiKey = process.env.SERP_API_KEY;

const createFactoryDependencies = () => {
	const fetcher = {
		createFetcher: vi.fn(),
	} as unknown as PlaywrightWebsiteFetcher;
	const ocrClient = {
		create: vi.fn(),
	} as unknown as TesseractOCRClient;

	return {
		fetcher,
		ocrClient,
	};
};

describe("EmailGeneratorFactory", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	test("factory creates generator with default configuration", () => {
		const { fetcher, ocrClient } = createFactoryDependencies();
		const generator = new EmailGeneratorFactory(
			fromMailbox!,
			ehloHostName!,
			apiKey!,
		).createEmailGenerator(fetcher, ocrClient, {});

		expect(generator).toHaveProperty("domainFinder.config", domainFinderConfig);
		expect(generator).toHaveProperty(
			"domainFinder.domainConfidenceScorer.config",
			{
				passingScore: domainConfidenceScorerConfig.passingScore,
				weights: {
					sourceWeight: 0.26,
					frequencyWeight: 0.36,
					substringWeight: 0.2,
					mxWeight: 0.18,
				},
			},
		);
		expect(generator).toHaveProperty(
			"domainFinder.companyWebsiteEmailEvidenceCollector.config",
			companyWebsiteCollectionConfig,
		);
		expect(generator).toHaveProperty(
			"domainFinder.webSearchEmailEvidenceCollector.config",
			webSearcherConfig,
		);
		expect(generator).toHaveProperty(
			"domainFinder.webSearchEmailEvidenceCollector.dependencies.webSearcher.config",
			{ queryAddons: webSearcherQueryAddons },
		);
		expect(generator).toHaveProperty(
			"domainFinder.companyWebsiteEmailEvidenceCollector.dependencies.websiteCrawler.parserStrategies.1.ocrExtractionStrategy.config",
			ocrPdfExtractionStrategyConfig,
		);
		expect(generator).toHaveProperty(
			"domainFinder.companyWebsiteEmailEvidenceCollector.dependencies.websiteCrawler.patternInferrer.patternInferenceStrategies.0.config",
			slidingWindowPatternInferenceStrategyConfig,
		);
		expect(generator).toHaveProperty(
			"patternFinder.smtpPatternFinder.inferredEmailConfidenceScorer.config",
			{
				passingScore: inferredEmailConfidenceScorerConfig.passingScore,
				weights: {
					domainWeight: 0.38,
					smtpWeight: 0.24,
					patternWeight: 0.38,
				},
			},
		);
		expect(generator).toHaveProperty(
			"patternFinder.smtpPatternFinder.config",
			smtpPatternFinderConfig,
		);
	});

	test("factory passes through custom configuration overrides", () => {
		const { fetcher, ocrClient } = createFactoryDependencies();
		const configurables: Partial<Configurables> = {
			domainFinderConfig: {
				numDomainsToReturn: 3,
				maxNumberConcurrentMxSearches: 1,
			},
			smtpPatternFinderConfig: {
				catchAllEmailLocalPart: "override-catch-all",
				emailScoringConfig: {
					passingScore: 80,
					weights: {
						domainWeight: 31,
						smtpWeight: 60,
						patternWeight: 9,
					},
				},
			},
			inferredEmailConfidenceScorerConfig: {
				passingScore: 82,
				weights: {
					domainWeight: 30,
					smtpWeight: 60,
					patternWeight: 10,
				},
			},
			domainConfidenceScorerConfig: {
				passingScore: 75,
				weights: {
					sourceWeight: 40,
					frequencyWeight: 30,
					substringWeight: 20,
					mxWeight: 10,
				},
			},
			companyWebsiteCollectionConfig: { numPagesToCrawl: 5 },
			webSearcherQueryAddons: ["override query"],
			webSearcherConfig: { numPagesToSearch: 4 },
			ocrPdfExtractionStrategyConfig: {
				maxTextDensity: 30,
				minPassingConfidence: 80,
				maxControlCharacterRatio: 0.05,
				screenshotScale: 3,
			},
			slidingWindowPatternInferenceStrategyConfig: {
				wordRange: 50,
				windowSize: 5,
				patternContextRange: 15,
			},
		};

		const generator = new EmailGeneratorFactory(
			fromMailbox!,
			ehloHostName!,
			apiKey!,
		).createEmailGenerator(fetcher, ocrClient, configurables);

		expect(generator).toHaveProperty(
			"domainFinder.config",
			configurables.domainFinderConfig,
		);
		expect(generator).toHaveProperty(
			"domainFinder.domainConfidenceScorer.config",
			{
				passingScore: configurables.domainConfidenceScorerConfig?.passingScore,
				weights: {
					sourceWeight: 0.4,
					frequencyWeight: 0.3,
					substringWeight: 0.2,
					mxWeight: 0.1,
				},
			},
		);
		expect(generator).toHaveProperty(
			"domainFinder.companyWebsiteEmailEvidenceCollector.config",
			configurables.companyWebsiteCollectionConfig,
		);
		expect(generator).toHaveProperty(
			"domainFinder.webSearchEmailEvidenceCollector.config",
			configurables.webSearcherConfig,
		);
		expect(generator).toHaveProperty(
			"domainFinder.webSearchEmailEvidenceCollector.dependencies.webSearcher.config",
			{ queryAddons: configurables.webSearcherQueryAddons },
		);
		expect(generator).toHaveProperty(
			"domainFinder.companyWebsiteEmailEvidenceCollector.dependencies.websiteCrawler.parserStrategies.1.ocrExtractionStrategy.config",
			configurables.ocrPdfExtractionStrategyConfig,
		);
		expect(generator).toHaveProperty(
			"domainFinder.companyWebsiteEmailEvidenceCollector.dependencies.websiteCrawler.patternInferrer.patternInferenceStrategies.0.config",
			configurables.slidingWindowPatternInferenceStrategyConfig,
		);
		expect(generator).toHaveProperty(
			"patternFinder.smtpPatternFinder.inferredEmailConfidenceScorer.config",
			{
				passingScore:
					configurables.inferredEmailConfidenceScorerConfig?.passingScore,
				weights: {
					domainWeight: 0.3,
					smtpWeight: 0.6,
					patternWeight: 0.1,
				},
			},
		);
		expect(generator).toHaveProperty(
			"patternFinder.smtpPatternFinder.config.emailScoringConfig",
			{
				passingScore: 80,
				weights: {
					domainWeight: 31,
					smtpWeight: 60,
					patternWeight: 9,
				},
			},
		);
		expect(generator).toHaveProperty(
			"patternFinder.smtpPatternFinder.config",
			configurables.smtpPatternFinderConfig,
		);
	});
});
