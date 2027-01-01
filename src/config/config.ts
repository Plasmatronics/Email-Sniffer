import { OCRExtractionConfig, WebsiteFetcherConfig } from "../crawling";
import {
	DomainConfidenceScorerConfig,
	DomainFinderConfig,
	SubstringSimilarityScorerConfig,
} from "../domain";
import type { InferredEmailConfidenceScorerConfig } from "../email-inference/InferredEmailConfidenceScorer";
import type {
	CompanyWebsiteCollectionConfig,
	WebSearchCollectionConfig,
} from "../evidence/EmailEvidenceCollector";
import { SMTPPatternFinderConfig } from "../patterns";
import type { SlidingWindowPatternInferenceStrategyConfig } from "../patterns/EmailPatternInferrer/patternInferenceStrategy/SlidingWindowPatternInferenceStrategy";

export const slidingWindowPatternInferenceStrategyConfig: SlidingWindowPatternInferenceStrategyConfig =
	{
		wordRange: 100,
		windowSize: 3,
		patternContextRange: 10,
	};

export const webSearcherQueryAddons = ["contact filetype:pdf", "contact"];
export const companyWebsiteCollectionConfig: CompanyWebsiteCollectionConfig = {
	numPagesToCrawl: 20,
};

export const ocrPdfExtractionStrategyConfig: OCRExtractionConfig = {
	maxTextDensity: 25,
	minPassingConfidence: 70,
	maxControlCharacterRatio: 0.02,
	screenshotScale: 2,
};

export const inferredEmailConfidenceScorerConfig: InferredEmailConfidenceScorerConfig =
	{
		passingScore: 70,
		weights: {
			smtpWeight: 24,
			domainWeight: 38,
			patternWeight: 38,
		},
	};
export const smtpInferredEmailConfidenceScorerConfig: InferredEmailConfidenceScorerConfig =
	{
		passingScore: 70,
		weights: {
			smtpWeight: 55,
			domainWeight: 41,
			patternWeight: 4,
		},
	};

export const domainConfidenceScorerConfig: DomainConfidenceScorerConfig = {
	passingScore: 70,
	weights: {
		sourceWeight: 26,
		frequencyWeight: 36,
		substringWeight: 20,
		mxWeight: 18,
	},
};

export const substringSimilarityScorerConfig: SubstringSimilarityScorerConfig =
	{
		minAllowableDomainLength: 3,
	};

export const domainFinderConfig: DomainFinderConfig = {
	numDomainsToReturn: 1,
	maxNumberConcurrentMxSearches: 10,
};

export const smtpPatternFinderConfig: SMTPPatternFinderConfig = {
	catchAllEmailLocalPart: "emailSnifferCatchAllTestingLocal",
	emailScoringConfig: smtpInferredEmailConfidenceScorerConfig,
};
export const webSearcherConfig: WebSearchCollectionConfig = {
	numPagesToSearch: 2,
};

export const MAX_CONTENT_LENGTH = 25_000_000;

export const websiteFetcherConfig: WebsiteFetcherConfig = {
	maxContentLength: MAX_CONTENT_LENGTH,
	timeout: 20_000,
};

export type Configurables = {
	domainFinderConfig: DomainFinderConfig;
	substringSimilarityScorerConfig: SubstringSimilarityScorerConfig;
	smtpPatternFinderConfig: SMTPPatternFinderConfig;
	inferredEmailConfidenceScorerConfig: InferredEmailConfidenceScorerConfig;
	domainConfidenceScorerConfig: DomainConfidenceScorerConfig;
	companyWebsiteCollectionConfig: CompanyWebsiteCollectionConfig;
	webSearcherQueryAddons: string[];
	webSearcherConfig: WebSearchCollectionConfig;
	ocrPdfExtractionStrategyConfig: OCRExtractionConfig;
	slidingWindowPatternInferenceStrategyConfig: SlidingWindowPatternInferenceStrategyConfig;
};
