import {
	EmailInferenceRequest,
	SuccessfulEmailInferenceResults,
} from "../../application";
import { logger } from "../../infrastructure";
import { Logger } from "pino";
import { DomainSearchResults } from "../../domain";
import { SMTPPatternFinder } from "../SMTPPatternFinder";
import { WebPatternFinder } from "../WebPatternFinder";

export interface PatternFinderConfig {
	catchAllEmailLocalPart: string;
}

export class PatternFinder {
	private readonly serviceName = "PatternFinder";

	constructor(
		private smtpPatternFinder: SMTPPatternFinder,
		private webPatternFinder: WebPatternFinder,
	) {}

	async findPatterns(
		domainSearchResults: DomainSearchResults,
		inferenceReq: EmailInferenceRequest,
	): Promise<SuccessfulEmailInferenceResults> {
		const startTime = Date.now();
		const childLogger = logger.child({
			serviceName: this.serviceName,
			inferenceReq,
		});
		childLogger.info("Beginning pattern search");

		const failureReasons: string[] = [];
		const smtpPatternFinderCandidate =
			await this.smtpPatternFinder.findPatterns(
				domainSearchResults,
				inferenceReq,
			);
		if (smtpPatternFinderCandidate.success) {
			this.logSuccessfulPattern(
				childLogger,
				smtpPatternFinderCandidate,
				startTime,
			);
			return smtpPatternFinderCandidate;
		}
		failureReasons.push(smtpPatternFinderCandidate.reason);

		const webPatternFinderCandidate = await this.webPatternFinder.findPatterns(
			domainSearchResults,
			inferenceReq,
		);
		if (webPatternFinderCandidate.success) {
			this.logSuccessfulPattern(
				childLogger,
				webPatternFinderCandidate,
				startTime,
			);
			return webPatternFinderCandidate;
		}
		failureReasons.push(webPatternFinderCandidate.reason);

		throw new AggregateError(
			failureReasons,
			"Pattern search failed with all applicable strategies",
		);
	}

	private logSuccessfulPattern(
		childLogger: Logger,
		successfulCandidate: SuccessfulEmailInferenceResults,
		startTime: number,
	): void {
		childLogger.info(
			{ ...successfulCandidate, durationMs: Date.now() - startTime },
			"Pattern search completed successfully",
		);
	}
}
