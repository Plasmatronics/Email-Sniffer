import { extractDomain, getSourceConfidence } from "../../utils";
import { EmailEvidence } from "../../evidence/EmailEvidenceCollector";
import { logger } from "../../infrastructure";
import { EmailPattern, KnownEmailPattern } from "../../patterns";
import {
	AggregatedCatchAllStatus,
	DomainResult,
	VerificationResult,
} from "../../domain";
import {
	AggregatedDomainObservations,
	AggregatedEvidence,
	AggregatedResults,
	PatternFrequencies,
} from "./DomainAndPatternAggregator.types";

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
		const patternMaps = this.aggregatePatterns(
			results.flatMap((res) => res.patternMaps),
		);

		childLogger.debug(
			{
				domainResults: domainResults.length,
				durationMs: Date.now() - startTime,
			},
			"Result Aggregation Completed",
		);
		return {
			patternMaps,
			domainResults,
		};
	}

	aggregateEvidence(
		evidence: EmailEvidence[],
		companyUrl: string,
	): AggregatedEvidence {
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
		const patternMaps = this.buildpatternMaps(evidence);

		childLogger.debug(
			{
				domainObservations: domainObservationsMap.size,
				durationMs: Date.now() - startTime,
			},
			"Evidence Aggregation Completed",
		);
		return {
			domainObservations: domainObservationsMap,
			patternMaps,
		};
	}

	aggregatePatterns(
		patternMaps: Array<AggregatedResults["patternMaps"]>,
	): AggregatedResults["patternMaps"] {
		const aggregatedPatterns = new Map<string, PatternFrequencies>();

		for (const domainPatternMaps of patternMaps) {
			for (const [domain, patternMap] of domainPatternMaps) {
				if (!aggregatedPatterns.has(domain))
					aggregatedPatterns.set(domain, new Map<KnownEmailPattern, number>());

				const aggregatedPatternMap = aggregatedPatterns.get(domain)!;
				for (const [pattern, count] of patternMap) {
					aggregatedPatternMap.set(
						pattern,
						(aggregatedPatternMap.get(pattern) ?? 0) + count,
					);
				}
			}
		}

		return aggregatedPatterns;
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

	private buildpatternMaps(
		evidence: EmailEvidence[],
	): Map<string, PatternFrequencies> {
		const patternMaps = new Map<string, PatternFrequencies>();

		for (const { email, pattern, patternEligible } of evidence) {
			const domain = extractDomain(email);
			if (!domain || !patternEligible || pattern === EmailPattern.Unknown)
				continue;

			if (!patternMaps.has(domain))
				patternMaps.set(domain, new Map<KnownEmailPattern, number>());

			const domainPatternMap = patternMaps.get(domain)!;

			domainPatternMap.set(pattern, (domainPatternMap.get(pattern) ?? 0) + 1);
		}

		return patternMaps;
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
