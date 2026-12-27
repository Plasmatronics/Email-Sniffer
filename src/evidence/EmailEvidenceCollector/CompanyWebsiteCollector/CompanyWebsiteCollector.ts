import { extractDomain } from "../../../utils";
import {
	DomainConfidenceScorer,
	VerificationResult,
} from "../../../domain/DomainConfidenceScorer";
import { WebsiteEmailCrawler } from "../../../crawling/WebsiteEmailCrawler";
import {
	EmailEvidenceCollector,
	EmailEvidence,
} from "../EmailEvidenceCollector";
import { DEFAULT_WEBSITE_FETCHER_CONFIG } from "../../../crawling";
import { logger } from "../../../infrastructure";

export interface CompanyWebsiteCollectionInput {
	companyUrl: string;
}
export interface CompanyWebsiteCollectionDependencies {
	websiteCrawler: WebsiteEmailCrawler;
	domainConfidenceScorer: DomainConfidenceScorer;
}
export interface CompanyWebsiteCollectionConfig {
	numPagesToCrawl: number;
}

export class CompanyWebsiteCollector extends EmailEvidenceCollector<
	CompanyWebsiteCollectionInput,
	CompanyWebsiteCollectionDependencies,
	CompanyWebsiteCollectionConfig
> {
	private readonly serviceName = "CompanyWebsiteCollector";

	constructor(
		dependencies: CompanyWebsiteCollectionDependencies,
		config: CompanyWebsiteCollectionConfig,
	) {
		super(dependencies, config);
	}

	async collect(
		input: CompanyWebsiteCollectionInput,
	): Promise<EmailEvidence[]> {
		const startTime = Date.now();
		const { companyUrl } = input;
		const childLogger = logger.child({
			serviceName: this.serviceName,
			companyUrl,
		});
		childLogger.debug("Collecting website evidence");

		const normalizedCompanyUrl = extractDomain(companyUrl);
		if (!normalizedCompanyUrl) {
			childLogger.warn(
				{ durationMs: Date.now() - startTime },
				"Unable to collect evidence because the company URL is malformed",
			);

			return [];
		}

		const crawlResultsMap = await this.dependencies.websiteCrawler.crawl(
			companyUrl,
			{
				maxPages: this.config!.numPagesToCrawl,
				...DEFAULT_WEBSITE_FETCHER_CONFIG,
			},
		);

		const emailEvidenceArr: EmailEvidence[] = [];
		for (const [sourceUrl, emailAndInferredPatternArr] of Object.entries(
			crawlResultsMap,
		)) {
			for (const {
				email,
				pattern,
				patternEligible,
			} of emailAndInferredPatternArr) {
				const domain = extractDomain(email);

				const validationResults =
					this.dependencies.domainConfidenceScorer.scoreObservation(
						sourceUrl,
						domain,
						normalizedCompanyUrl,
					);
				if (validationResults.verificationResult !== VerificationResult.Pass)
					continue;

				emailEvidenceArr.push({
					email,
					pattern,
					source: sourceUrl,
					domainConfidence: validationResults.domainConfidence,
					patternEligible,
				});
			}
		}

		childLogger.debug(
			{
				evidence: emailEvidenceArr.length,
				durationMs: Date.now() - startTime,
			},
			"Evidence collection completed",
		);

		return emailEvidenceArr;
	}
}
