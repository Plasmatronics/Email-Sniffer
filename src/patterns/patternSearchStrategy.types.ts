import { EmailInferenceRequest, EmailInferenceResults } from "../application";
import { DomainSearchResults } from "../domain";

export interface PatternFinderStrategy {
	findPatterns(
		domainSearchResults: DomainSearchResults,
		inferenceReq: EmailInferenceRequest,
	): Promise<EmailInferenceResults>;
}
