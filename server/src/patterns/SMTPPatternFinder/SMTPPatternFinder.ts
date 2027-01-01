import {
	EmailInferenceCandidate,
	EmailInferenceRequest,
	EmailInferenceResults,
	SuccessfulEmailInferenceResults,
} from "../../application";
import { SMTPVerificationResult, SMTPVerifier } from "../../verification";
import { EmailPattern, generateEmailLocalPartMap } from "../emailPatterns";
import { logger } from "../../infrastructure";
import {
	AggregatedResults,
	InferredEmailConfidenceScorer,
	InferredEmailConfidenceScorerConfig,
} from "../../email-inference";
import { Logger } from "pino";
import { DomainResult, DomainSearchResults } from "../../domain";
import { PatternFinderStrategy } from "../patternSearchStrategy.types";

export interface SMTPPatternFinderConfig {
	catchAllEmailLocalPart: string;
	emailScoringConfig: InferredEmailConfidenceScorerConfig;
}

export class SMTPPatternFinder implements PatternFinderStrategy {
	private readonly serviceName = "SMTPPatternFinder";
	private catchAllSMTPMap = new Map<string, SMTPVerificationResult>();
	private smtpAttemptedDomains = new Set<string>();
	private acceptedCandidatesByDomain = new Map<
		string,
		EmailInferenceCandidate
	>();

	constructor(
		private smtpVerifier: SMTPVerifier,
		private inferredEmailConfidenceScorer: InferredEmailConfidenceScorer,
		private config: SMTPPatternFinderConfig,
	) {}

	async findPatterns(
		domainSearchResults: DomainSearchResults,
		inferenceReq: EmailInferenceRequest,
	): Promise<EmailInferenceResults> {
		this.acceptedCandidatesByDomain.clear();
		this.smtpAttemptedDomains.clear();

		const startTime = Date.now();
		const childLogger = logger.child({
			serviceName: this.serviceName,
			inferenceReq,
		});
		childLogger.info("Beginning SMTP Pattern Iteration");

		try {
			const acceptedCandidate = await this.processNonCatchAllDomains(
				{
					patternMaps: domainSearchResults.patternMaps,
					domainResults: domainSearchResults.domainResults,
				},
				inferenceReq,
				childLogger,
			);
			if (!acceptedCandidate)
				throw new Error("Unable to find a candidate through SMTP Iteration");

			childLogger.info(
				{
					confidence: acceptedCandidate.confidence,
					durationMs: Date.now() - startTime,
				},
				"Acceptable candidate found",
			);
			return acceptedCandidate;
		} catch (err: unknown) {
			const reason = `SMTP Pattern Inference Failed: ${err instanceof Error ? err.message : "An unknown error ocurred"}`;
			childLogger.warn({ err }, reason);

			return {
				success: false,
				reason,
			};
		}
	}

	private async processNonCatchAllDomains(
		rankedDomainAndPatternAggregation: AggregatedResults,
		inferenceReq: EmailInferenceRequest,
		childLogger: Logger,
	): Promise<SuccessfulEmailInferenceResults | undefined> {
		const { domainResults: rankedDomains, patternMaps } =
			rankedDomainAndPatternAggregation;

		for (const domainResult of rankedDomains) {
			await this.getCatchAllVerification(domainResult);
			if (domainResult.catchAll !== "not-catch-all") continue;

			const existingAcceptedCandidate = this.acceptedCandidatesByDomain.get(
				domainResult.domain,
			);
			if (existingAcceptedCandidate) {
				const rescoredCandidate =
					this.inferredEmailConfidenceScorer.scoreSingleCandidate(
						{
							...existingAcceptedCandidate,
							catchAll: domainResult.catchAll,
							domainConfidence: domainResult.domainConfidence,
						},
						patternMaps.get(domainResult.domain)!,
						this.config.emailScoringConfig,
					);
				if (rescoredCandidate.success) return rescoredCandidate;
				continue;
			}

			if (this.smtpAttemptedDomains.has(domainResult.domain)) continue;
			this.smtpAttemptedDomains.add(domainResult.domain);

			const firstAcceptedCandidate = await this.getFirstAcceptedCandidate(
				domainResult,
				inferenceReq.firstName,
				inferenceReq.lastName,
				childLogger,
			);
			if (!firstAcceptedCandidate) continue;
			this.acceptedCandidatesByDomain.set(
				domainResult.domain,
				firstAcceptedCandidate,
			);

			const scoredCandidate =
				this.inferredEmailConfidenceScorer.scoreSingleCandidate(
					firstAcceptedCandidate,
					patternMaps.get(domainResult.domain)!,
					this.config.emailScoringConfig,
				);
			if (scoredCandidate.success) return scoredCandidate;
		}

		return undefined;
	}

	private async getCatchAllVerification(
		domainResult: DomainResult,
	): Promise<SMTPVerificationResult> {
		const existingVerification = this.catchAllSMTPMap.get(domainResult.domain);
		if (existingVerification) {
			this.applyCatchAllStatus(domainResult, existingVerification);
			return existingVerification;
		}

		const verification = await this.enrichCatchAllStatus(domainResult);
		this.catchAllSMTPMap.set(domainResult.domain, verification);
		return verification;
	}

	private async getFirstAcceptedCandidate(
		topDomain: DomainResult,
		firstName: string,
		lastName: string,
		childLogger: Logger,
	): Promise<EmailInferenceCandidate | undefined> {
		for (const pattern of Object.values(EmailPattern)) {
			if (pattern === EmailPattern.Unknown) continue;

			const domain = topDomain.domain;
			const emailLocalPart = generateEmailLocalPartMap[pattern](
				firstName,
				lastName,
			);
			const email = `${emailLocalPart}@${domain}`.toLowerCase();

			try {
				const smtpVerification = await this.smtpVerifier.verify(
					email,
					topDomain.mxRecords,
				);
				if (smtpVerification.status === "accepted") {
					return {
						catchAll: topDomain.catchAll,
						domainConfidence: topDomain.domainConfidence,
						smtpVerificationResult: smtpVerification,
						pattern: pattern,
						email,
					};
				}
			} catch (err: unknown) {
				childLogger.warn({ err, email }, "SMTP verification failed");
			}
		}

		return undefined;
	}

	private async enrichCatchAllStatus(
		domain: DomainResult,
	): Promise<SMTPVerificationResult> {
		const smtpVerification = await this.smtpVerifier.verify(
			`${this.config.catchAllEmailLocalPart}@${domain.domain}`,
			domain.mxRecords,
		);

		this.applyCatchAllStatus(domain, smtpVerification);
		return smtpVerification;
	}

	private applyCatchAllStatus(
		domain: DomainResult,
		smtpVerification: SMTPVerificationResult,
	): void {
		if (smtpVerification.status === "accepted") domain.catchAll = "catch-all";
		else if (smtpVerification.status === "rejected")
			domain.catchAll = "not-catch-all";
		else domain.catchAll = "unknown";
	}
}
