import { getFullDomain } from "tldts";
import { getKeywordsFromUrl } from "./getKeywordsFromUrl";
import { getUrlWeightFromKeywords } from "./getUrlWeightFromKeywords";

export const TRUSTED_PAGE_PATHS: Record<string, number> = {
	contact: 100,
	team: 90,
	staff: 90,
	leadership: 90,
	people: 90,
	privacy: 90,
	about: 80,
	legal: 80,
	terms: 80,
	careers: 70,
	jobs: 70,
	help: 70,
	support: 70,
	press: 60,
	media: 60,
	newsroom: 60,
	blog: 30,
	news: 30,
};

const MIN_COMPANY_PAGE_SCORE = 30;

export function getSourceConfidence(
	source: string,
	companyUrl: string,
): number {
	const sourceDomain = normalizeUrlToDomain(source);
	const companyDomain = normalizeUrlToDomain(companyUrl);
	if (!sourceDomain || sourceDomain !== companyDomain) return 0;

	try {
		const trimmedUrl = source.trim();
		const absoluteUrl = trimmedUrl.startsWith("//")
			? `https:${trimmedUrl}`
			: /^[a-z][a-z\d+.-]*:\/\//i.test(trimmedUrl)
				? trimmedUrl
				: `https://${trimmedUrl}`;
		const keywords = getKeywordsFromUrl(absoluteUrl);
		const urlConfidenceScore = getUrlWeightFromKeywords(
			keywords,
			TRUSTED_PAGE_PATHS,
		);
		return Math.max(MIN_COMPANY_PAGE_SCORE, urlConfidenceScore);
	} catch {
		return 0;
	}
}

function normalizeUrlToDomain(url: string): string {
	const parsedDomain = getFullDomain(url);
	return parsedDomain?.replace(/^www\./i, "") ?? "";
}
