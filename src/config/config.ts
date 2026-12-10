import type { EmailGeneratorConfig } from "../application/EmailGenerator";
import type { InferredEmailConfidenceScorerConfig } from "../email-inference/InferredEmailConfidenceScorer";
import type {
	CompanyWebsiteCollectionConfig,
	WebSearchCollectionConfig,
} from "../evidence/EmailEvidenceCollector";

export const webSearcherQueryAddons = ["contact filetype:pdf", "contact"];
export const companyWebsiteCollectionConfig: CompanyWebsiteCollectionConfig = {
	numPagesToCrawl: 20,
};

export const inferredEmailConfidenceScorerConfig: InferredEmailConfidenceScorerConfig =
	{
		passingScore: 70,
		weights: {
			smtpWeight: 55,
			domainWeight: 38,
			patternWeight: 7,
		},
	};

export const emailGeneratorConfig: EmailGeneratorConfig = {
	catchAllEmailLocalPart: "emailSnifferCatchAllTestingLocal",
	numDomainsToVerify: 2,
};

export const webSearcherConfig: WebSearchCollectionConfig = {
	numPagesToSearch: 1,
};

export type Configurables = {
	emailGeneratorConfig: EmailGeneratorConfig;
	inferredEmailConfidenceScorerConfig: InferredEmailConfidenceScorerConfig;
	companyWebsiteCollectionConfig: CompanyWebsiteCollectionConfig;
	webSearcherQueryAddons: string[];
	webSearcherConfig: WebSearchCollectionConfig;
};
