import { getDomainWithoutSuffix } from "tldts";
import { DomainResult } from "../domain";

export const getSecondLevelDomain = (domain: string): string => {
	const domainWithoutSuffix = getDomainWithoutSuffix(domain);
	if (!domainWithoutSuffix) return "";

	return domainWithoutSuffix;
};

export const getRankedDomains = (domains: DomainResult[]): DomainResult[] => {
	return domains.toSorted((a, b) => {
		const domainConfidenceDiff = b.domainConfidence - a.domainConfidence;
		return domainConfidenceDiff ? domainConfidenceDiff : b.count - a.count;
	});
};
