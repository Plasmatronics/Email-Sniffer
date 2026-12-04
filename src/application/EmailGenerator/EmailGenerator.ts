import { Logger } from "pino";
import { logger } from "../../infrastructure";
import {
	EmailPattern,
	generateEmailLocalPartMap,
	KnownEmailPattern,
} from "../../shared";
import { normalizeCompanyURL } from "../../utils";
import {
	DomainResult,
	EmailGeneratorDependencies,
	EmailInferenceResults,
	EmailGeneratorConfig,
	SearchInformation,
	EmailInferenceCandidate,
	SuccessfulEmailInferenceResults,
} from "./EmailGenerator.types";
import { DomainAndPatternAggregation } from "../../email-inference";
import type { SMTPVerificationResult } from "../../verification/SMTPVerifier";

export class EmailGenerator {
	private readonly serviceName = "EmailGenerator";

	constructor(
		private readonly dependencies: EmailGeneratorDependencies,
		private readonly options: EmailGeneratorConfig,
	) {}

	async inferEmail(
		emailInfo: SearchInformation,
	): Promise<EmailInferenceResults> {
		const startTime = Date.now();
		const childLogger = logger.child({
			serviceName: this.serviceName,
			companyUrl: emailInfo.companyUrl,
		});
		childLogger.info("Starting inference");

		try {
			const normalizedCompanyUrl = normalizeCompanyURL(emailInfo.companyUrl);
			if (!normalizedCompanyUrl)
				throw new Error("companyUrl is not syntactically correct.");

			let { domainResults, serpConducted, patternFreq } = await this.findDomain(
				normalizedCompanyUrl,
				childLogger,
			);
			let rankedDomains = this.getRankedDomains(domainResults);
			if (!rankedDomains.length) throw new Error("Could not find a domain");

			const catchAllSMTPMap = new Map<string, SMTPVerificationResult>();
			const smtpAttemptedDomains = new Set<string>();
			const acceptedCandidatesByDomain = new Map<
				string,
				EmailInferenceCandidate
			>();

			let acceptedCandidate = await this.processNonCatchAllDomains(
				rankedDomains,
				smtpAttemptedDomains,
				catchAllSMTPMap,
				acceptedCandidatesByDomain,
				emailInfo,
				childLogger,
				patternFreq,
			);
			if (acceptedCandidate) {
				childLogger.info(
					{
						confidence: acceptedCandidate.confidence,
						durationMs: Date.now() - startTime,
					},
					"Inference completed",
				);
				return acceptedCandidate;
			}

			if (!serpConducted) {
				const webSearchEmailEvidence =
					await this.dependencies.webSearchEmailEvidenceCollector.collect({
						companyUrl: normalizedCompanyUrl,
						topChoiceDomain: rankedDomains[0]?.domain,
					});
				const webSearchAggregation =
					await this.dependencies.domainResultAndPatternAggregator.aggregateEvidence(
						webSearchEmailEvidence,
					);
				const combinedAggregation =
					this.dependencies.domainResultAndPatternAggregator.aggregateResults([
						{ domainResults, patternFreq },
						webSearchAggregation,
					]);

				rankedDomains = this.getRankedDomains(
					combinedAggregation.domainResults,
				);
				patternFreq = combinedAggregation.patternFreq;

				acceptedCandidate = await this.processNonCatchAllDomains(
					rankedDomains,
					smtpAttemptedDomains,
					catchAllSMTPMap,
					acceptedCandidatesByDomain,
					emailInfo,
					childLogger,
					patternFreq,
				);
				if (acceptedCandidate) {
					childLogger.info(
						{
							confidence: acceptedCandidate.confidence,
							durationMs: Date.now() - startTime,
						},
						"Inference completed",
					);
					return acceptedCandidate;
				}
			}

			const pattern = this.getMostPopularPattern(patternFreq);
			const topCatchAllDomainResult = rankedDomains.find(
				(domainResult) => domainResult.catchAll !== "not-catch-all",
			);
			if (!pattern || !topCatchAllDomainResult)
				throw new Error("Could not retrieve top pattern or domain result");

			const emailLocalPart = generateEmailLocalPartMap[pattern](
				emailInfo.firstName,
				emailInfo.lastName,
			);
			const inferredEmail =
				`${emailLocalPart}@${topCatchAllDomainResult.domain}`.toLowerCase();
			const scoredCandidate = this.scoreCandidate(
				{
					catchAll: topCatchAllDomainResult.catchAll,
					domainConfidence: topCatchAllDomainResult.domainConfidence,
					smtpVerificationResult: await this.dependencies.smtpVerifier.verify(
						inferredEmail,
						topCatchAllDomainResult.mxRecords,
					),
					pattern,
					email: inferredEmail,
				},
				patternFreq,
			);
			if (!scoredCandidate.success)
				throw new Error("No suitable candidates found");

			childLogger.info(
				{
					confidence: scoredCandidate.confidence,
					durationMs: Date.now() - startTime,
				},
				"Inference completed",
			);
			return scoredCandidate;
		} catch (err: unknown) {
			childLogger.error(
				{ err, durationMs: Date.now() - startTime },
				"Inference failed",
			);
			return {
				success: false,
				reason: `${err instanceof Error ? err.message : "An unknown error has occurred"}`,
			};
		}
	}

	private async processNonCatchAllDomains(
		rankedDomains: DomainResult[],
		smtpAttemptedDomains: Set<string>,
		catchAllSMTPMap: Map<string, SMTPVerificationResult>,
		acceptedCandidatesByDomain: Map<string, EmailInferenceCandidate>,
		emailInfo: SearchInformation,
		childLogger: Logger,
		patternFreq: Map<KnownEmailPattern, number>,
	): Promise<SuccessfulEmailInferenceResults | undefined> {
		for (const domainResult of rankedDomains) {
			await this.getCatchAllVerification(domainResult, catchAllSMTPMap);
			if (domainResult.catchAll !== "not-catch-all") continue;

			const existingAcceptedCandidate = acceptedCandidatesByDomain.get(
				domainResult.domain,
			);
			if (existingAcceptedCandidate) {
				const rescoredCandidate = this.scoreCandidate(
					{
						...existingAcceptedCandidate,
						catchAll: domainResult.catchAll,
						domainConfidence: domainResult.domainConfidence,
					},
					patternFreq,
				);
				if (rescoredCandidate.success) return rescoredCandidate;
				continue;
			}

			if (smtpAttemptedDomains.has(domainResult.domain)) continue;
			smtpAttemptedDomains.add(domainResult.domain);

			const firstAcceptedCandidate = await this.getFirstAcceptedCandidate(
				domainResult,
				emailInfo.firstName,
				emailInfo.lastName,
				childLogger,
			);
			if (!firstAcceptedCandidate) continue;
			acceptedCandidatesByDomain.set(
				domainResult.domain,
				firstAcceptedCandidate,
			);

			const scoredCandidate = this.scoreCandidate(
				firstAcceptedCandidate,
				patternFreq,
			);
			if (scoredCandidate.success) return scoredCandidate;
		}

		return undefined;
	}

	private async findDomain(
		normalizedCompanyUrl: string,
		childLogger: Logger,
	): Promise<DomainAndPatternAggregation & { serpConducted: boolean }> {
		try {
			childLogger.info({ normalizedCompanyUrl }, "Beginning domain search");

			const companyWebsiteEmailEvidence =
				await this.dependencies.companyWebsiteEmailEvidenceCollector.collect({
					companyUrl: normalizedCompanyUrl,
				});
			const domainAndPatternAggregation =
				await this.dependencies.domainResultAndPatternAggregator.aggregateEvidence(
					companyWebsiteEmailEvidence,
				);
			if (domainAndPatternAggregation.domainResults.length) {
				return {
					...domainAndPatternAggregation,
					serpConducted: false,
				};
			}

			childLogger.debug(
				{ normalizedCompanyUrl },
				"Could not find domain through scraping company website, attempting to SERP",
			);

			const webSearchEmailEvidence =
				await this.dependencies.webSearchEmailEvidenceCollector.collect({
					companyUrl: normalizedCompanyUrl,
				});
			const webSearchDomainAndPatternAggregation =
				await this.dependencies.domainResultAndPatternAggregator.aggregateEvidence(
					webSearchEmailEvidence,
				);
			return {
				...webSearchDomainAndPatternAggregation,
				serpConducted: true,
			};
		} catch (err: unknown) {
			throw new Error(
				`Could not find domain information for ${normalizedCompanyUrl}`,
				{ cause: err },
			);
		}
	}

	private getRankedDomains(domains: DomainResult[]): DomainResult[] {
		return domains.toSorted((a, b) => {
			const domainConfidenceDiff = b.domainConfidence - a.domainConfidence;
			return domainConfidenceDiff ? domainConfidenceDiff : b.count - a.count;
		});
	}

	private async getCatchAllVerification(
		domainResult: DomainResult,
		catchAllSMTPMap: Map<string, SMTPVerificationResult>,
	): Promise<SMTPVerificationResult> {
		const existingVerification = catchAllSMTPMap.get(domainResult.domain);
		if (existingVerification) {
			this.applyCatchAllStatus(domainResult, existingVerification);
			return existingVerification;
		}

		const verification = await this.enrichCatchAllStatus(domainResult);
		catchAllSMTPMap.set(domainResult.domain, verification);
		return verification;
	}

	private async enrichCatchAllStatus(
		domain: DomainResult,
	): Promise<SMTPVerificationResult> {
		const smtpVerification = await this.dependencies.smtpVerifier.verify(
			`${this.options.catchAllEmailLocalPart}@${domain.domain}`,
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

	private getMostPopularPattern(
		patternFreq: Map<KnownEmailPattern, number>,
	): KnownEmailPattern | undefined {
		let topPattern: KnownEmailPattern | undefined = undefined;
		for (const [pattern, count] of patternFreq) {
			const curTopCount = topPattern ? (patternFreq.get(topPattern) ?? 0) : 0;
			if (count > curTopCount) topPattern = pattern;
		}

		return topPattern;
	}

	private scoreCandidate(
		candidate: EmailInferenceCandidate,
		patternFreq: Map<KnownEmailPattern, number>,
	): EmailInferenceResults {
		return this.dependencies.inferredEmailConfidenceScorer.scoreCandidates(
			[candidate],
			patternFreq,
		)[0];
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
				const smtpVerification = await this.dependencies.smtpVerifier.verify(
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
}
