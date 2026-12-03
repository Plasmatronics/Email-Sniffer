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
import { getDomainWithoutSuffix } from "tldts";

export interface WebSearchCollectionInput {
	companyUrl: string;
	topChoiceDomain?: string;
}

export interface WebSearchCollectionDependencies {
	websiteCrawler: WebsiteEmailCrawler;
	domainConfidenceScorer: DomainConfidenceScorer;
	webSearcher: WebSearcher;
}

export class WebSearchCollector extends EmailEvidenceCollector<
	WebSearchCollectionInput,
	WebSearchCollectionDependencies
> {
	private readonly serviceName = "WebSearchCollector";

	constructor(dependencies: WebSearchCollectionDependencies) {
		super(dependencies);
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
		const normalizedTopChoiceDomain = getDomainWithoutSuffix(
			topChoiceDomain ?? "",
		);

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
				? `@${normalizedTopChoiceDomain}`
				: normalizedCompanyUrl,
		);

		const pdfScrapingRes = await Promise.allSettled(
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
						this.dependencies.domainConfidenceScorer.validateDomain(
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

		const errors = pdfScrapingRes
			.filter((res) => res.status === "rejected")
			.map((res) => res.reason);
		if (errors.length) {
			for (const err of errors)
				childLogger.warn(
					{ err, durationMs: Date.now() - startTime },
					"Web search result crawl failed",
				);
		}

		const evidence = pdfScrapingRes.flatMap((res) =>
			res.status === "fulfilled" ? res.value : [],
		);
		childLogger.debug(
			{ evidence: evidence.length, durationMs: Date.now() - startTime },
			"Evidence collection completed",
		);

		return evidence;
	}
}
