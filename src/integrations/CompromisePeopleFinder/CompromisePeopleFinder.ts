import nlp from "compromise";
import { normalizeNameWord } from "../../utils";

export interface PeopleFinder {
	findPeople(searchableStr: string): string[];
	includesPerson(
		firstName: string,
		lastName: string,
		searchableStr: string,
	): boolean;
}

export class CompromisePeopleFinder implements PeopleFinder {
	constructor() {}

	findPeople(searchableStr: string): string[] {
		return nlp(searchableStr)
			.people()
			.out("array")
			.map((name) => this.normalizeName(name.split(/\s+[-–—]\s+/u)[0]))
			.filter(Boolean);
	}

	includesPerson(
		firstName: string,
		lastName: string,
		searchableStr: string,
	): boolean {
		const firstWords = this.getComparisonWords(firstName);
		const lastWords = this.getComparisonWords(lastName);
		if (!firstWords.length || !lastWords.length) return false;

		return this.findPeople(searchableStr).some((name) => {
			const nameWords = this.getComparisonWords(name);

			return (
				nameWords.length >= firstWords.length + lastWords.length &&
				firstWords.every((word, index) => nameWords[index] === word) &&
				lastWords.every(
					(word, index) =>
						nameWords[nameWords.length - lastWords.length + index] === word,
				)
			);
		});
	}

	private getComparisonWords(name: string): string[] {
		return this.normalizeName(name)
			.split(" ")
			.map(normalizeNameWord)
			.filter(Boolean);
	}

	private normalizeName(name: string): string {
		return name
			.toLowerCase()
			.replace(/^[^\p{L}\p{M}]+|[^\p{L}\p{M}]+$/gu, "")
			.replace(/['’]s$/u, "")
			.replace(/\s+/gu, " ");
	}
}
