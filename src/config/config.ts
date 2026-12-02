import type { EmailGeneratorConfig } from "../application/EmailGenerator";
import type { InferredEmailConfidenceScorerConfig } from "../email-inference/InferredEmailConfidenceScorer";
import type { CompanyWebsiteCollectionConfig } from "../evidence/EmailEvidenceCollector";

export const webSearcherQueryAddons = ["filetype:pdf", "email"];

export const companyWebsiteCollectionConfig: CompanyWebsiteCollectionConfig = {
	numPagesToCrawl: 20,
};

export const inferredEmailConfidenceScorerConfig: InferredEmailConfidenceScorerConfig =
	{
		passingScore: 75,
		weights: {
			smtpWeight: 35,
			domainWeight: 25,
			patternWeight: 40,
		},
	};

export const emailGeneratorConfig: EmailGeneratorConfig = {
	catchAllEmailLocalPart: "emailSnifferCatchAllTestingLocal",
	numPatternsToVerify: 5,
	numDomainsToVerify: 3,
};

export type Configurables = {
	emailGeneratorConfig: EmailGeneratorConfig;
	inferredEmailConfidenceScorerConfig: InferredEmailConfidenceScorerConfig;
	companyWebsiteCollectionConfig: CompanyWebsiteCollectionConfig;
	webSearcherQueryAddons: string[];
};
