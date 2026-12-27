import { extractDomain } from "../../../utils";
import {
	DomainConfidenceScorer,
	VerificationResult,
} from "../../../domain/DomainConfidenceScorer";
import { WebSearcher } from "../../../search/WebSearcher";
import { WebsiteEmailCrawler } from "../../../crawling/WebsiteEmailCrawler";
import {
	EmailEvidenceCollector,
	EmailEvidence,
} from "../EmailEvidenceCollector";
import { DEFAULT_WEBSITE_FETCHER_CONFIG } from "../../../crawling";
import { logger } from "../../../infrastructure";

export interface WebSearchCollectionInput {
	companyUrl: string;
	topChoiceDomain?: string;
}
export interface WebSearchCollectionConfig {
	numPagesToSearch: number;
}

export interface WebSearchCollectionDependencies {
	websiteCrawler: WebsiteEmailCrawler;
	domainConfidenceScorer: DomainConfidenceScorer;
	webSearcher: WebSearcher;
}

export class WebSearchCollector extends EmailEvidenceCollector<
	WebSearchCollectionInput,
	WebSearchCollectionDependencies,
	WebSearchCollectionConfig
> {
	private readonly serviceName = "WebSearchCollector";

	constructor(
		protected readonly dependencies: WebSearchCollectionDependencies,
		protected readonly config: WebSearchCollectionConfig,
	) {
		super(dependencies, config);
	}

	async collect(input: WebSearchCollectionInput): Promise<EmailEvidence[]> {
		const startTime = Date.now();
		const { topChoiceDomain, companyUrl } = input;
		const childLogger = logger.child({
			serviceName: this.serviceName,
			companyUrl,
			topChoiceDomain,
		});
		childLogger.debug("Collecting web search evidence");

		const normalizedCompanyUrl = extractDomain(companyUrl);
		const normalizedTopChoiceDomain = topChoiceDomain
			? extractDomain(topChoiceDomain)
			: "";

		if (!normalizedCompanyUrl || !normalizedTopChoiceDomain) {
			if (topChoiceDomain && !normalizedTopChoiceDomain)
				childLogger.warn(
					"Malformed top-choice domain; falling back to company domain",
				);

			if (!normalizedCompanyUrl) {
				childLogger.warn(
					{ durationMs: Date.now() - startTime },
					"Unable to collect evidence because the company URL is malformed",
				);
				return [];
			}
		}

		const searchResults = await this.dependencies.webSearcher.fetchResults(
			normalizedTopChoiceDomain
				? `"@${normalizedTopChoiceDomain}"`
				: `"${normalizedCompanyUrl}"`,
			this.config.numPagesToSearch,
		);
		const scrapingRes = await Promise.allSettled(
			searchResults.map(async (res) => {
				const urlToInferenceMap = await this.dependencies.websiteCrawler.crawl(
					res.link,
					{
						maxPages: 1,
						...DEFAULT_WEBSITE_FETCHER_CONFIG,
					},
				);

				const emailEvidenceArr: EmailEvidence[] = [];
				if (!(res.link in urlToInferenceMap)) return emailEvidenceArr;

				for (const { email, pattern, patternEligible } of urlToInferenceMap[
					res.link
				]) {
					const domain = extractDomain(email);

					const validationResults =
						this.dependencies.domainConfidenceScorer.scoreObservation(
							res.link,
							domain,
							normalizedCompanyUrl,
						);
					if (validationResults.verificationResult !== VerificationResult.Pass)
						continue;

					emailEvidenceArr.push({
						email,
						pattern,
						source: res.link,
						domainConfidence: validationResults.domainConfidence,
						patternEligible,
					});
				}

				return emailEvidenceArr;
			}),
		);

		const errors = scrapingRes
			.filter((res) => res.status === "rejected")
			.map((res) => res.reason);
		if (errors.length) {
			for (const err of errors)
				childLogger.warn(
					{ err, durationMs: Date.now() - startTime },
					"Web search result crawl failed",
				);
		}

		const evidence = scrapingRes.flatMap((res) =>
			res.status === "fulfilled" ? res.value : [],
		);
		childLogger.debug(
			{ evidence: evidence, durationMs: Date.now() - startTime },
			"Evidence collection completed",
		);

		return evidence;
	}
}
