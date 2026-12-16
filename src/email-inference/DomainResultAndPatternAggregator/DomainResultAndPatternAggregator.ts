import { extractDomain } from "../../utils";
import { EmailEvidence } from "../../evidence/EmailEvidenceCollector";
import { MXRecordRetriever } from "../../verification/MXRecordRetriever";
import { logger } from "../../infrastructure";
import type { Logger } from "pino";
import { EmailPattern, KnownEmailPattern } from "../../patterns";
import { AggregatedCatchAllStatus, DomainResult } from "../../domain";

export interface DomainAndPatternAggregation {
	patternFreq: Map<KnownEmailPattern, number>;
	domainResults: DomainResult[];
}

export interface EmailEvidenceWithCount extends EmailEvidence {
	count: number;
}

export class DomainResultAndPatternAggregator {
	private readonly serviceName = "DomainResultAndPatternAggregator";

	constructor(private mxRecordRetriever: MXRecordRetriever) {}

	aggregateResults(
		results: DomainAndPatternAggregation[],
	): DomainAndPatternAggregation {
		const startTime = Date.now();
		const childLogger = logger.child({
			serviceName: this.serviceName,
			results: results.length,
		});
		childLogger.debug("Aggregating results");

		const patternFreq = new Map<KnownEmailPattern, number>();
		const domainResultsMap = this.buildDomainResultsMap(
			results.flatMap((res) => res.domainResults),
		);

		for (const result of results) {
			for (const [pattern, count] of result.patternFreq) {
				patternFreq.set(pattern, (patternFreq.get(pattern) ?? 0) + count);
			}
		}
		const domainResults = [...Object.values(domainResultsMap)];

		childLogger.debug(
			{
				patterns: patternFreq.size,
				domainResults: domainResults.length,
				durationMs: Date.now() - startTime,
			},
			"Result Aggregation Completed",
		);
		return {
			patternFreq,
			domainResults,
		};
	}

	async aggregateEvidence(
		evidence: EmailEvidence[],
	): Promise<DomainAndPatternAggregation> {
		const startTime = Date.now();
		const childLogger = logger.child({
			serviceName: this.serviceName,
			evidence: evidence.length,
		});
		childLogger.debug("Aggregating evidence");

		const domainMap = this.buildPreMxLookupMap(evidence);
		const patternFreq = this.buildPatternFreq(evidence);
		const domainResults = await this.enrichDomainsWithMx(
			domainMap,
			childLogger,
		);

		childLogger.debug(
			{
				patterns: patternFreq.size,
				domainResults: domainResults.length,
				durationMs: Date.now() - startTime,
			},
			"Evidence Aggregation Completed",
		);
		return {
			domainResults,
			patternFreq,
		};
	}

	async aggregateEvidenceAndResults(
		evidence: EmailEvidence[],
		results: DomainResult[],
	): Promise<DomainAndPatternAggregation> {
		const startTime = Date.now();
		const childLogger = logger.child({
			serviceName: this.serviceName,
			evidence: evidence.length,
			results: results.length,
		});
		childLogger.debug("Aggregating evidence and results");

		const domainResultsMap = this.buildDomainResultsMap(results);
		const patternFreq = this.buildPatternFreq(evidence);

		const domainMap = this.buildPreMxLookupMap(evidence);
		for (const [domain, emailEvidenceWithCount] of Object.entries(domainMap)) {
			const prev = domainResultsMap[domain];
			if (prev) {
				domainResultsMap[domain] = {
					...prev,
					count: prev.count + emailEvidenceWithCount.count,
					domainConfidence: Math.max(
						emailEvidenceWithCount.domainConfidence,
						prev.domainConfidence,
					),
				};

				delete domainMap[domain];
			}
		}

		const enrichedDomains = await this.enrichDomainsWithMx(
			domainMap,
			childLogger,
		);
		const domainResults = [
			...enrichedDomains,
			...Object.values(domainResultsMap),
		];

		childLogger.debug(
			{
				patterns: patternFreq.size,
				domainResults: domainResults.length,
				durationMs: Date.now() - startTime,
			},
			"Result And Evidence Aggregation Completed",
		);
		return {
			domainResults,
			patternFreq,
		};
	}

	private async enrichDomainsWithMx(
		domainMap: Record<string, EmailEvidenceWithCount>,
		childLogger: Logger,
	): Promise<DomainResult[]> {
		const startTime = Date.now();
		const domainResults = await Promise.allSettled(
			Object.entries(domainMap).map(
				async ([domain, emailEvidenceWithCount]): Promise<DomainResult> => {
					const mxRecords = await this.mxRecordRetriever.findMXRecords(domain);

					return {
						domain,
						count: emailEvidenceWithCount.count,
						domainConfidence: emailEvidenceWithCount.domainConfidence,
						mxRecords,
						catchAll: "unknown",
					};
				},
			),
		);

		const errors = domainResults
			.filter((res) => res.status === "rejected")
			.map((res) => res.reason);
		if (errors.length) {
			for (const err of errors)
				childLogger.warn(
					{ err, durationMs: Date.now() - startTime },
					"Failed to enrich domain with MX records",
				);
		}

		return domainResults
			.filter((res) => res.status === "fulfilled")
			.map((res) => res.value);
	}

	private buildDomainResultsMap(
		domainResults: DomainResult[],
	): Record<string, DomainResult> {
		const domainResultsMap: Record<string, DomainResult> = {};

		for (const domainResult of domainResults) {
			const existingDomainResult = domainResultsMap[domainResult.domain];
			if (!existingDomainResult) {
				domainResultsMap[domainResult.domain] = { ...domainResult };
				continue;
			}

			domainResultsMap[domainResult.domain] = {
				...existingDomainResult,
				count: existingDomainResult.count + domainResult.count,
				domainConfidence: Math.max(
					existingDomainResult.domainConfidence,
					domainResult.domainConfidence,
				),
				mxRecords: existingDomainResult.mxRecords.length
					? existingDomainResult.mxRecords
					: domainResult.mxRecords,
				catchAll: this.resolveCatchAllStatus(
					existingDomainResult.catchAll,
					domainResult.catchAll,
				),
			};
		}

		return domainResultsMap;
	}

	private buildPreMxLookupMap(
		evidence: EmailEvidence[],
	): Record<string, EmailEvidenceWithCount> {
		const domainMap: Record<string, EmailEvidenceWithCount> = {};

		for (const {
			email,
			pattern,
			source,
			domainConfidence,
			patternEligible,
		} of evidence) {
			const domain = extractDomain(email);
			if (!domain) continue;

			const existingDomainRecord = domainMap[domain];
			if (
				!existingDomainRecord ||
				domainConfidence > existingDomainRecord.domainConfidence
			) {
				domainMap[domain] = {
					email,
					pattern,
					source,
					domainConfidence,
					count: existingDomainRecord?.count ?? 0,
					patternEligible,
				};
			}

			domainMap[domain].count++;
		}

		return domainMap;
	}

	private buildPatternFreq(
		evidence: EmailEvidence[],
	): Map<KnownEmailPattern, number> {
		const patternFreq = new Map<KnownEmailPattern, number>(
			Object.values(EmailPattern)
				.filter((pattern) => pattern !== EmailPattern.Unknown)
				.map((pattern) => [pattern as KnownEmailPattern, 0] as const),
		);

		for (const { email, pattern, patternEligible } of evidence) {
			const domain = extractDomain(email);
			if (!domain || !patternEligible) continue;

			if (pattern !== EmailPattern.Unknown)
				patternFreq.set(pattern, (patternFreq.get(pattern) ?? 0) + 1);
		}

		return patternFreq;
	}

	private resolveCatchAllStatus(
		catchAllOne: AggregatedCatchAllStatus,
		catchAllTwo: AggregatedCatchAllStatus,
	): AggregatedCatchAllStatus {
		const set = new Set<AggregatedCatchAllStatus>([catchAllOne, catchAllTwo]);
		if (set.has("conflicting")) return "conflicting";
		if (set.size === 1) return catchAllOne;

		const conflictingOpposites =
			set.has("catch-all") && set.has("not-catch-all");
		if (conflictingOpposites) return "conflicting";

		return catchAllOne === "unknown" ? catchAllTwo : catchAllOne;
	}
}
