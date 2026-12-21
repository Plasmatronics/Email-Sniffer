import { ExtractedEmail } from "../../../processing";
import { PatternInference } from "../../emailPatterns";

export interface PatternInferenceContext {
	emailExtraction: ExtractedEmail;
	chunkedDocument: string[];
}

export interface PatternInferenceStrategy {
	findPattern(context: PatternInferenceContext): PatternInference | undefined;
}
