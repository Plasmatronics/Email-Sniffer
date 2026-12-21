import { ExtractedEmail } from "../../processing/EmailExtractor";
import { TextChunker } from "../../processing/TextChunker";
import { logger } from "../../infrastructure";
import { extractLocalPart } from "../../utils";
import {
	EmailPattern,
	generateEmailLocalPartMap,
	PatternInference,
} from "../emailPatterns";
import { PatternInferenceStrategy } from "./patternInferenceStrategy";

export class EmailPatternInferrer {
	private readonly serviceName = "EmailPatternInferrer";

	constructor(
		private readonly chunker: TextChunker,
		private readonly patternInferenceStrategies: PatternInferenceStrategy[],
	) {}

	inferEmailPatterns(
		extractedEmails: ExtractedEmail[],
		document: string,
	): PatternInference[] {
		const startTime = Date.now();
		const childLogger = logger.child({
			serviceName: this.serviceName,
			emails: extractedEmails.length,
		});
		childLogger.debug("Attempting batch email pattern inference");
		const chunkedDocument = this.chunker.chunk(document);
		const inferredEmailsAndPatterns: PatternInference[] = [];

		for (const emailExtraction of extractedEmails) {
			const inferrence = this.findPattern(emailExtraction, chunkedDocument);
			if (inferrence) inferredEmailsAndPatterns.push(inferrence);
		}

		childLogger.debug(
			{
				inferences: inferredEmailsAndPatterns.length,
				durationMs: Date.now() - startTime,
			},
			"Batch email pattern inference completed",
		);
		return inferredEmailsAndPatterns;
	}

	private findPattern(
		emailExtraction: ExtractedEmail,
		chunkedDocument: string[],
	): PatternInference | undefined {
		const { email, patternEligible } = emailExtraction;
		const emailLocalPart = extractLocalPart(email);
		if (!emailLocalPart) return undefined;

		const fallbackInference: PatternInference = {
			patternEligible: patternEligible,
			pattern: EmailPattern.Unknown,
			email,
		};
		if (!patternEligible) return fallbackInference;

		for (const strategy of this.patternInferenceStrategies) {
			const inference = strategy.findPattern({
				emailExtraction,
				chunkedDocument,
			});

			if (inference && inference.pattern !== EmailPattern.Unknown)
				return inference;
		}

		return fallbackInference;
	}
}
