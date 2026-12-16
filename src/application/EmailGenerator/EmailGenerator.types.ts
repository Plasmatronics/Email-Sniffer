import { SMTPVerificationResult } from "../../verification/SMTPVerifier";
import { AggregatedCatchAllStatus, CatchAllStatus } from "../../domain";
import { KnownEmailPattern } from "../../patterns";

export interface EmailInferenceRequest {
	firstName: string;
	lastName: string;
	companyUrl: string;
}

export interface EmailInferenceCandidate {
	catchAll: AggregatedCatchAllStatus;
	domainConfidence: number;
	smtpVerificationResult: SMTPVerificationResult;
	pattern: KnownEmailPattern;
	email: string;
}

export interface SuccessfulEmailInferenceResults {
	catchAll: CatchAllStatus;
	confidence: number;
	success: true;
	pattern: KnownEmailPattern;
	inferredEmail: string;
}

export interface FailedEmailInferenceResults {
	success: false;
	reason: string;
}

export type EmailInferenceResults =
	SuccessfulEmailInferenceResults | FailedEmailInferenceResults;
