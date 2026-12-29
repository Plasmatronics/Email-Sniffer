import { extractDomain, validateEmail } from "../../../utils";
import type { DomainResult } from "../../../domain";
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
	rankedDomains: DomainResult[];
}
export interface WebSearchCollectionConfig {
	numPagesToSearch: number;
}

export interface WebSearchCollectionDependencies {
	websiteCrawler: WebsiteEmailCrawler;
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
		const { rankedDomains, companyUrl } = input;
		const childLogger = logger.child({
			serviceName: this.serviceName,
			companyUrl,
			rankedDomains,
		});
		childLogger.debug("Collecting web search evidence");

		const normalizedCompanyUrl = extractDomain(companyUrl);
		if (!normalizedCompanyUrl) {
			childLogger.warn(
				{ durationMs: Date.now() - startTime },
				"Unable to collect evidence because the company URL is malformed",
			);
			return [];
		}
		const allowedDomains = new Set<string>(
			rankedDomains.map((domain) => domain.domain.toLowerCase()),
		);
		const topChoiceDomain = rankedDomains[0]?.domain.toLowerCase();

		const searchResults = await this.dependencies.webSearcher.fetchResults(
			topChoiceDomain ? `"@${topChoiceDomain}"` : `"${normalizedCompanyUrl}"`,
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
					if (
						!validateEmail(email) ||
						(allowedDomains.size && !allowedDomains.has(extractDomain(email)))
					)
						continue;

					emailEvidenceArr.push({
						email,
						pattern,
						source: res.link,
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
