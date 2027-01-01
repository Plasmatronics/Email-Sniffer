import { VerificationResult } from "../DomainConfidenceScorer";

export type CatchAllStatus = "catch-all" | "not-catch-all" | "unknown";
export type AggregatedCatchAllStatus = CatchAllStatus | "conflicting";

export interface DomainResult extends DomainObservation {
	mxRecords: string[];
	domainConfidence: number;
	catchAll: AggregatedCatchAllStatus;
	verificationResult: VerificationResult;
	count: number;
}

export interface DomainObservation {
	domain: string;
	source: string;
}
