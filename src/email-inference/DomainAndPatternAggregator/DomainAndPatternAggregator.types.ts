import { DomainObservation, DomainResult } from "../../domain";
import { EmailEvidence } from "../../evidence";
import { KnownEmailPattern } from "../../patterns";

export type DomainObservations = Map<string, AggregatedDomainObservations>;
export type PatternFrequencies = Map<KnownEmailPattern, number>;

export interface AggregatedEvidence {
	patternMaps: Map<string, PatternFrequencies>;
	domainObservations: DomainObservations;
}

export interface AggregatedDomainObservations extends DomainObservation {
	count: number;
}

export interface AggregatedResults {
	patternMaps: Map<string, PatternFrequencies>;
	domainResults: DomainResult[];
}

export interface EmailEvidenceWithCount extends EmailEvidence {
	count: number;
}
