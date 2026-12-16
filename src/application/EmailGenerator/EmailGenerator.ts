import { logger } from "../../infrastructure";
import { normalizeCompanyURL } from "../../utils";
import {
	EmailInferenceResults,
	EmailInferenceRequest,
} from "./EmailGenerator.types";
import { DomainFinder } from "../../domain";
import { PatternFinder } from "../../patterns";

export class EmailGenerator {
	private readonly serviceName = "EmailGenerator";

	constructor(
		private domainFinder: DomainFinder,
		private patternFinder: PatternFinder,
	) {}

	async inferEmail(
		inferenceReq: EmailInferenceRequest,
	): Promise<EmailInferenceResults> {
		const startTime = Date.now();
		const childLogger = logger.child({
			serviceName: this.serviceName,
			companyUrl: inferenceReq.companyUrl,
		});
		childLogger.info("Starting inference");

		try {
			const normalizedCompanyUrl = normalizeCompanyURL(inferenceReq.companyUrl);
			if (!normalizedCompanyUrl)
				throw new Error("companyUrl is not syntactically correct.");

			const domainSearchResults =
				await this.domainFinder.findDomains(normalizedCompanyUrl);

			const topCandidate = await this.patternFinder.findPatterns(
				domainSearchResults,
				{ ...inferenceReq, companyUrl: normalizedCompanyUrl },
			);

			childLogger.info(
				{
					confidence: topCandidate.confidence,
					durationMs: Date.now() - startTime,
				},
				"Inference completed",
			);

			return topCandidate;
		} catch (err: unknown) {
			childLogger.error(
				{ err, durationMs: Date.now() - startTime },
				"Inference failed",
			);
			return {
				success: false,
				reason: `${err instanceof Error ? err.message : "An unknown error has occurred"}`,
			};
		}
	}
}
