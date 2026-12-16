export type CatchAllStatus = "catch-all" | "not-catch-all" | "unknown";
export type AggregatedCatchAllStatus = CatchAllStatus | "conflicting";

export interface DomainResult {
	domain: string;
	mxRecords: string[];
	domainConfidence: number;
	catchAll: AggregatedCatchAllStatus;
	count: number;
}
