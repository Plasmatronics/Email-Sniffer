import { extractLocalPart } from "../../../../utils";
import {
	EmailPattern,
	generateEmailLocalPartMap,
	PatternInference,
} from "../../../emailPatterns";
import {
	PatternInferenceContext,
	PatternInferenceStrategy,
} from "../patternInferenceStrategy.types";

export interface SlidingWindowPatternInferenceStrategyConfig {
	wordRange: number;
	windowSize: number;
}

export class SlidingWindowPatternInferenceStrategy implements PatternInferenceStrategy {
	constructor(
		private readonly config: SlidingWindowPatternInferenceStrategyConfig,
	) {}

	findPattern(context: PatternInferenceContext): PatternInference | undefined {
		const { wordRange, windowSize } = this.config;
		const { emailExtraction, chunkedDocument } = context;
		const { email, wordIndex, patternEligible } = emailExtraction;

		const emailLocalPart = extractLocalPart(email);
		if (!emailLocalPart) return undefined;
		if (!patternEligible) {
			return { pattern: EmailPattern.Unknown, email, patternEligible: false };
		}

		const n = chunkedDocument.length;
		const leftLimit = Math.max(0, wordIndex - wordRange);
		const rightLimit = Math.min(n - 1, wordIndex + wordRange);

		let backwardL = Math.max(0, wordIndex - windowSize);
		let backwardR = wordIndex - 1;

		let forwardL = wordIndex + 1;
		let forwardR = Math.min(wordIndex + windowSize, n - 1);

		while (backwardL >= leftLimit || forwardR <= rightLimit) {
			if (backwardL >= leftLimit) {
				for (const [firstName, lastName] of this.getNameCandidates(
					chunkedDocument.slice(backwardL, backwardR + 1),
					"backward",
				)) {
					const pattern = this.retrieveCorrectPattern(
						firstName,
						lastName,
						emailLocalPart,
					);
					if (pattern) return { pattern, email, patternEligible };
				}

				backwardL--;
				backwardR--;
			}

			if (forwardR <= rightLimit) {
				for (const [firstName, lastName] of this.getNameCandidates(
					chunkedDocument.slice(forwardL, forwardR + 1),
					"forward",
				)) {
					const pattern = this.retrieveCorrectPattern(
						firstName,
						lastName,
						emailLocalPart,
					);
					if (pattern) return { pattern, email, patternEligible };
				}

				forwardL++;
				forwardR++;
			}
		}

		return undefined;
	}

	private getNameCandidates(
		words: string[],
		direction: "backward" | "forward",
	): [string, string][] {
		const cleanedWords = words
			.map((word) =>
				word
					.normalize("NFD")
					.replace(/[\u0300-\u036f]/g, "")
					.toLowerCase()
					.replace(/[^a-z]/g, ""),
			)
			.filter(Boolean);

		const candidatePairs: Array<{
			firstIndex: number;
			secondIndex: number;
			span: number;
		}> = [];

		for (let firstIndex = 0; firstIndex < cleanedWords.length; firstIndex++) {
			for (
				let secondIndex = firstIndex + 1;
				secondIndex < cleanedWords.length;
				secondIndex++
			) {
				candidatePairs.push({
					firstIndex,
					secondIndex,
					span: secondIndex - firstIndex,
				});
			}
		}

		candidatePairs.sort((left, right) => {
			const edgeComparison =
				direction === "backward"
					? right.secondIndex - left.secondIndex
					: left.firstIndex - right.firstIndex;
			if (edgeComparison !== 0) return edgeComparison;

			const spanComparison = left.span - right.span;
			if (spanComparison !== 0) return spanComparison;

			return left.firstIndex - right.firstIndex;
		});

		return candidatePairs.flatMap(({ firstIndex, secondIndex }) => [
			[cleanedWords[firstIndex], cleanedWords[secondIndex]],
			[cleanedWords[secondIndex], cleanedWords[firstIndex]],
		]);
	}

	/*
	Can chunk email generation map these into categories, to prune impossible paths
	(i.e an email with a dot will never match one without)
	But will only examine this in case of need for further optimization
	*/
	private retrieveCorrectPattern(
		firstName: string,
		lastName: string,
		localEmailPart: string,
	): EmailPattern | undefined {
		for (const [pattern, emailGenerator] of Object.entries(
			generateEmailLocalPartMap,
		)) {
			const generatedEmail = emailGenerator(firstName, lastName);
			if (generatedEmail.toLowerCase() === localEmailPart.toLowerCase())
				return pattern as EmailPattern;
		}

		return undefined;
	}
}
