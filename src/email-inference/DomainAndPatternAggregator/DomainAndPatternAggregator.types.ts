import { DomainObservation, DomainResult } from "../../domain";
import { EmailEvidence } from "../../evidence";
import { KnownEmailPattern } from "../../patterns";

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
