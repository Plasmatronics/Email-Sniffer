export interface VerifiedDomainData {
	domainConfidence: number;
	domain: string;
	verificationResult: VerificationResult;
}

export enum VerificationResult {
	Pass,
	Fail,
}

export interface DomainScorerWeights {
	sourceWeight: number;
	frequencyWeight: number;
	substringWeight: number;
	mxWeight: number;
}

export interface DomainConfidenceScorerConfig {
	passingScore: number;
	weights: DomainScorerWeights;
}
