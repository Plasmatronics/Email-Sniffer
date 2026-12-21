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

export class SlidingWindowPatternInferenceStrategy implements PatternInferenceStrategy {
	constructor() {}

	findPattern(context: PatternInferenceContext): PatternInference | undefined {
		const { emailExtraction, chunkedDocument } = context;
		const { email, wordIndex, patternEligible } = emailExtraction;

		const emailLocalPart = extractLocalPart(email);
		if (!emailLocalPart) return undefined;
		if (!patternEligible) {
			return { pattern: EmailPattern.Unknown, email, patternEligible: false };
		}

		const n = chunkedDocument.length;

		let backwardL = Math.max(0, wordIndex - 3);
		let backwardR = wordIndex - 1;

		let forwardL = wordIndex + 1;
		let forwardR = Math.min(wordIndex + 3, n - 1);

		while (backwardL >= 0 || forwardR < n) {
			if (backwardL >= 0) {
				for (const [firstName, lastName] of this.getNameCandidates(
					chunkedDocument.slice(backwardL, backwardR + 1),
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

			if (forwardR < n) {
				for (const [firstName, lastName] of this.getNameCandidates(
					chunkedDocument.slice(forwardL, forwardR + 1),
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

		return { pattern: EmailPattern.Unknown, email, patternEligible: false };
	}

	private getNameCandidates(words: string[]): [string, string][] {
		const cleanedWords = words
			.map((word) =>
				word
					.normalize("NFD")
					.replace(/[\u0300-\u036f]/g, "")
					.toLowerCase()
					.replace(/[^a-z]/g, ""),
			)
			.filter(Boolean);

		const NUM_WORDS_IN_NAME = 2;
		const seen = new Set<number>();

		const allPermutations: Array<[string, string]> = [];
		const curPermutation: string[] = [];

		const dfs = (): void => {
			if (curPermutation.length === NUM_WORDS_IN_NAME) {
				allPermutations.push([...curPermutation] as [string, string]);
				return;
			}

			for (let i = 0; i < cleanedWords.length; i++) {
				if (seen.has(i)) continue;
				curPermutation.push(cleanedWords[i]);
				seen.add(i);

				dfs();

				curPermutation.pop();
				seen.delete(i);
			}

			return;
		};
		dfs();

		return allPermutations;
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
