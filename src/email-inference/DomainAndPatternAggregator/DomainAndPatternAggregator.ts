import { extractDomain, getSourceConfidence } from "../../utils";
import { EmailEvidence } from "../../evidence/EmailEvidenceCollector";
import { logger } from "../../infrastructure";
import { EmailPattern, KnownEmailPattern } from "../../patterns";
import {
	AggregatedCatchAllStatus,
	DomainObservation,
	DomainResult,
	VerificationResult,
} from "../../domain";

export interface AggregatedEvidence {
	patternFreq: Map<KnownEmailPattern, number>;
	domainObservations: Map<string, AggregatedDomainObservations>;
}

export interface AggregatedDomainObservations extends DomainObservation {
	count: number;
}

export interface AggregatedResults {
	patternFreq: Map<KnownEmailPattern, number>;
	domainResults: DomainResult[];
}

export interface EmailEvidenceWithCount extends EmailEvidence {
	count: number;
}

export class DomainAndPatternAggregator {
	private readonly serviceName = "DomainAndPatternAggregator";

	aggregateResults(
		results: AggregatedResults[],
		companyUrl: string,
	): AggregatedResults {
		const startTime = Date.now();
		const childLogger = logger.child({
			serviceName: this.serviceName,
			results: results.length,
		});
		childLogger.debug({ companyUrl }, "Aggregating results");

		const domainResultsMap = this.aggregateDomainResults(
			results.flatMap((res) => res.domainResults),
			companyUrl,
		);
		const domainResults = [...Object.values(domainResultsMap)];
		const patternFreq = this.aggregatePatternFreq(
			results.flatMap((res) => res.patternFreq),
		);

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
		companyUrl: string,
	): Promise<AggregatedEvidence> {
		const startTime = Date.now();
		const childLogger = logger.child({
			serviceName: this.serviceName,
			evidence: evidence.length,
		});
		childLogger.debug("Aggregating evidence");

		const domainObservationsMap = this.buildAggregatedDomainObservationsMap(
			evidence,
			companyUrl,
		);
		const patternFreq = this.buildPatternFreq(evidence);

		childLogger.debug(
			{
				patterns: patternFreq.size,
				domainObservations: domainObservationsMap.size,
				durationMs: Date.now() - startTime,
			},
			"Evidence Aggregation Completed",
		);
		return {
			domainObservations: domainObservationsMap,
			patternFreq,
		};
	}

	private buildAggregatedDomainObservationsMap(
		evidence: EmailEvidence[],
		companyUrl: string,
	): Map<string, AggregatedDomainObservations> {
		const observationsMap = new Map<string, AggregatedDomainObservations>();

		for (const { email, source } of evidence) {
			const domain = extractDomain(email);
			if (!domain) continue;

			const existingObservation = observationsMap.get(domain);

			observationsMap.set(domain, {
				...existingObservation,
				domain,
				source:
					getSourceConfidence(existingObservation?.source ?? "", companyUrl) <=
					getSourceConfidence(source, companyUrl)
						? source
						: (existingObservation?.source ?? source),
				count: (existingObservation?.count ?? 0) + 1,
			});
		}

		return observationsMap;
	}

	private aggregateDomainResults(
		results: DomainResult[],
		companyUrl: string,
	): Record<string, DomainResult> {
		const domainMap: Record<string, DomainResult> = {};

		for (const {
			domain,
			domainConfidence,
			source,
			mxRecords,
			catchAll,
			verificationResult,
			count,
		} of results) {
			const existingDomainRecord = domainMap[domain];

			const sourceScore = getSourceConfidence(source, companyUrl);
			const prevSourceScore = getSourceConfidence(
				existingDomainRecord?.source ?? "",
				companyUrl,
			);

			domainMap[domain] = {
				domain,
				source:
					sourceScore >= prevSourceScore ? source : existingDomainRecord.source,
				count: (existingDomainRecord?.count ?? 0) + count,
				mxRecords:
					(existingDomainRecord?.mxRecords ?? []).length <= mxRecords.length
						? mxRecords
						: existingDomainRecord.mxRecords,
				domainConfidence: Math.max(
					existingDomainRecord?.domainConfidence ?? 0,
					domainConfidence,
				),
				catchAll: this.resolveCatchAllStatus(
					catchAll,
					existingDomainRecord ? existingDomainRecord.catchAll : catchAll,
				),
				verificationResult:
					existingDomainRecord?.verificationResult ===
						VerificationResult.Pass ||
					verificationResult === VerificationResult.Pass
						? VerificationResult.Pass
						: VerificationResult.Fail,
			};
		}

		return domainMap;
	}

	private aggregatePatternFreq(
		patternMaps: Map<KnownEmailPattern, number>[],
	): Map<KnownEmailPattern, number> {
		const patternFreq = new Map<KnownEmailPattern, number>();

		for (const map of patternMaps) {
			for (const [pattern, count] of map) {
				patternFreq.set(pattern, (patternFreq.get(pattern) ?? 0) + count);
			}
		}

		return patternFreq;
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
