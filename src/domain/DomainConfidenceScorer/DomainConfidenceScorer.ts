import { getFullDomain } from "tldts";
import {
	VerificationResult,
	VerifiedDomainData,
} from "./DomainConfidenceScorer.types";
import { TRUSTED_PAGE_PATHS } from "./trustedPagePaths";
import {
	clampScore,
	normalizeWeights,
	getKeywordsFromUrl,
	getSecondLevelDomain,
	getUrlWeightFromKeywords,
} from "../../utils";
import { logger } from "../../infrastructure";
import { Logger } from "pino";

export interface DomainScorerWeights {
	sourceWeight: number;
	frequencyWeight: number;
	substringWeight: number;
}

export interface DomainConfidenceScorerConfig {
	passingScore: number;
	weights: DomainScorerWeights;
}

const MIN_ALLOWABLE_DOMAIN_LENGTH = 3;
const MAX_SCORE = 100;
export const FOUND_ON_COMPANY_PAGE_MIN_SCORE = 30;

const FREQUENCY_CONFIDENCE_EXPONENT = 3;
const ASYMPTOTIC_SAMPLE_SIZE_FACTOR = 0.65;

export class DomainConfidenceScorer {
	private readonly serviceName = "DomainConfidenceScorer";

	constructor(private config: DomainConfidenceScorerConfig) {
		const normalizedWeights = normalizeWeights(config.weights);
		const normalizedPassingScore = clampScore(config.passingScore);
		this.config = {
			...this.config,
			weights: normalizedWeights,
			passingScore: normalizedPassingScore,
		};
	}

	scoreDomain(
		source: string,
		domain: string,
		companyUrl: string,
		timesEncountered: number,
		totalDomainEncounters: number,
	): VerifiedDomainData {
		const startTime = Date.now();
		const childLogger = logger.child({
			serviceName: this.serviceName,
			source,
			domain,
			companyUrl,
		});
		childLogger.debug("Validating domain");

		const validatedRequest = this.validateDomainAndUrls(
			source,
			domain,
			companyUrl,
			childLogger,
		);
		if (!validatedRequest) {
			return {
				domain,
				domainConfidence: 0,
				verificationResult: VerificationResult.Fail,
			};
		}
		const {
			normalizedSourceDomain,
			normalizedCompanyDomain,
			companySLD,
			candidateSLD,
		} = validatedRequest;

		const sourceContribution =
			this.calculateSourceContribution(
				source,
				normalizedSourceDomain,
				normalizedCompanyDomain,
				childLogger,
			) * this.config.weights.sourceWeight;
		const frequencyContribution =
			this.calculateFrequencyContribution(
				timesEncountered,
				totalDomainEncounters,
				childLogger,
			) * this.config.weights.frequencyWeight;
		const substringContribution =
			this.calculateSubstringContribution(candidateSLD, companySLD) *
			this.config.weights.substringWeight;

		const domainConfidence = clampScore(
			Math.ceil(
				sourceContribution + frequencyContribution + substringContribution,
			),
		);
		const verificationResult = this.getVerificationResult(domainConfidence);

		childLogger.info(
			{
				domainConfidence,
				verificationResult,
				durationMs: Date.now() - startTime,
			},
			"Domain validation completed",
		);
		return {
			domainConfidence,
			verificationResult,
			domain: domain,
		};
	}

	private validateDomainAndUrls(
		source: string,
		domain: string,
		companyUrl: string,
		childLogger: Logger,
	):
		| {
				normalizedSourceDomain: string;
				normalizedCompanyDomain: string;
				companySLD: string;
				candidateSLD: string;
		  }
		| undefined {
		const normalizedSourceDomain = this.normalizeUrlToDomain(source);
		if (!normalizedSourceDomain)
			childLogger.warn("Source URL Domain Extraction Failed");

		const normalizedCompanyDomain = this.normalizeUrlToDomain(companyUrl);
		const normalizedCandidateDomain = this.normalizeUrlToDomain(domain);
		const companySLD = getSecondLevelDomain(normalizedCompanyDomain);
		const candidateSLD = getSecondLevelDomain(normalizedCandidateDomain);
		if (
			!normalizedCompanyDomain ||
			!normalizedCandidateDomain ||
			!companySLD ||
			!candidateSLD
		) {
			childLogger.warn("Candidate or company domain extraction failed");
			return undefined;
		}

		return {
			normalizedSourceDomain,
			normalizedCompanyDomain,
			companySLD,
			candidateSLD,
		};
	}

	private getVerificationResult(domainConfidence: number): VerificationResult {
		if (domainConfidence >= this.config.passingScore)
			return VerificationResult.Pass;

		return VerificationResult.Fail;
	}

	private calculateSourceContribution(
		source: string,
		normalizedSourceDomain: string,
		normalizedCompanyDomain: string,
		childLogger: Logger,
	): number {
		return normalizedSourceDomain === normalizedCompanyDomain
			? this.getUrlConfidenceScore(source, childLogger)
			: 0;
	}

	private getUrlConfidenceScore(url: string, childLogger: Logger): number {
		try {
			const trimmedUrl = url.trim();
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

			return Math.max(FOUND_ON_COMPANY_PAGE_MIN_SCORE, urlConfidenceScore);
		} catch (err: unknown) {
			childLogger.warn({ err }, "Failed to get URL Confidence Score");

			return 0;
		}
	}

	private calculateFrequencyContribution(
		timesEncountered: number,
		totalDomainEncounters: number,
		childLogger: Logger,
	): number {
		if (!this.checkFrequencyValidity(timesEncountered, totalDomainEncounters)) {
			childLogger.warn("Frequency validation failed");
			return 0;
		}
		const proportion = timesEncountered / totalDomainEncounters;

		const candidateDomainStrength = proportion ** FREQUENCY_CONFIDENCE_EXPONENT;
		const otherDomainStrength =
			(1 - proportion) ** FREQUENCY_CONFIDENCE_EXPONENT;
		const dominance =
			candidateDomainStrength / (candidateDomainStrength + otherDomainStrength);
		const evidenceStrength =
			totalDomainEncounters /
			(totalDomainEncounters + ASYMPTOTIC_SAMPLE_SIZE_FACTOR);

		return dominance * evidenceStrength * MAX_SCORE;
	}

	private checkFrequencyValidity(
		timesEncountered: number,
		totalDomainEncounters: number,
	): boolean {
		return (
			Number.isInteger(timesEncountered) &&
			Number.isInteger(totalDomainEncounters) &&
			timesEncountered >= 0 &&
			totalDomainEncounters > 0 &&
			timesEncountered <= totalDomainEncounters
		);
	}

	private calculateSubstringContribution(
		unverifiedSLD: string,
		companyUrlSLD: string,
	): number {
		const shorterStr =
			companyUrlSLD.length > unverifiedSLD.length
				? unverifiedSLD
				: companyUrlSLD;
		const longerStr =
			companyUrlSLD.length > unverifiedSLD.length
				? companyUrlSLD
				: unverifiedSLD;
		if (shorterStr.length < MIN_ALLOWABLE_DOMAIN_LENGTH) {
			return shorterStr === longerStr ? MAX_SCORE : 0;
		}

		return this.findLongestCommonSubstringPercentage(shorterStr, longerStr);
	}

	private findLongestCommonSubstringPercentage(
		shorterStr: string,
		longerStr: string,
	): number {
		const cache: Record<string, number> = {};
		let maxOverlap = 0;

		const dfs = (shortCursor: number, longCursor: number): number => {
			if (shortCursor === shorterStr.length || longCursor === longerStr.length)
				return 0;

			const key = `${shortCursor}-${longCursor}`;
			if (key in cache) return cache[key]!;

			let curOverlap = 0;

			if (shorterStr[shortCursor] === longerStr[longCursor])
				curOverlap = 1 + dfs(shortCursor + 1, longCursor + 1);

			maxOverlap = Math.max(maxOverlap, curOverlap);
			cache[key] = curOverlap;

			return curOverlap;
		};

		for (let shortCursor = 0; shortCursor < shorterStr.length; shortCursor++) {
			for (let longCursor = 0; longCursor < longerStr.length; longCursor++) {
				dfs(shortCursor, longCursor);
			}
		}

		return (maxOverlap / longerStr.length) * 100;
	}

	private normalizeUrlToDomain(url: string): string {
		const parsedDomain = getFullDomain(url);
		if (!parsedDomain) return "";

		return parsedDomain.replace(/^www\./i, "");
	}
}
