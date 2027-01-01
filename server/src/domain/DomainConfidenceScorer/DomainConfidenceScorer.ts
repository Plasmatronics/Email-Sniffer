import { getFullDomain } from "tldts";
import {
	DomainConfidenceScorerConfig,
	VerificationResult,
	VerifiedDomainData,
} from "./DomainConfidenceScorer.types";
import {
	clampScore,
	normalizeWeights,
	getSourceConfidence,
	getSecondLevelDomain,
} from "../../utils";
import { logger } from "../../infrastructure";
import type { Logger } from "pino";
import { SubstringSimilarityScorer } from "../SubstringSimilarityScorer";

const MAX_SCORE = 100;

const FREQUENCY_CONFIDENCE_EXPONENT = 3;
const ASYMPTOTIC_SAMPLE_SIZE_FACTOR = 0.65;

export class DomainConfidenceScorer {
	private readonly serviceName = "DomainConfidenceScorer";

	constructor(
		private substringSimilarityScorer: SubstringSimilarityScorer,
		private config: DomainConfidenceScorerConfig,
	) {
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
		mxRecordsExist: boolean,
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
		const { companySLD, candidateSLD } = validatedRequest;

		const sourceContribution =
			getSourceConfidence(source, companyUrl) *
			this.config.weights.sourceWeight;
		const frequencyContribution =
			this.calculateFrequencyContribution(
				timesEncountered,
				totalDomainEncounters,
				childLogger,
			) * this.config.weights.frequencyWeight;
		const substringContribution =
			this.substringSimilarityScorer.calculateSubstringOverlap(
				candidateSLD,
				companySLD,
			) * this.config.weights.substringWeight;
		const mxContribution =
			this.calculateMxContribution(mxRecordsExist) *
			this.config.weights.mxWeight;

		const domainConfidence = clampScore(
			Math.ceil(
				sourceContribution +
					frequencyContribution +
					substringContribution +
					mxContribution,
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

	private calculateMxContribution(mxRecord: boolean): number {
		return mxRecord ? 100 : 0;
	}

	private getVerificationResult(domainConfidence: number): VerificationResult {
		if (domainConfidence >= this.config.passingScore)
			return VerificationResult.Pass;

		return VerificationResult.Fail;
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

	private normalizeUrlToDomain(url: string): string {
		const parsedDomain = getFullDomain(url);
		if (!parsedDomain) return "";

		return parsedDomain.replace(/^www\./i, "");
	}
}
