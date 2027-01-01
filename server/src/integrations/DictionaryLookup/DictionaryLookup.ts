import words from "an-array-of-english-words";

export interface DictionaryClient {
	hasWord(word: string): boolean;
}

export class DictionaryLookup implements DictionaryClient {
	private wordList = new Set<string>();

	constructor() {
		this.hydrateWordList();
	}

	hasWord(word: string): boolean {
		if (!word) return false;

		const cleanedWord = this.normalize(word);
		return this.wordList.has(cleanedWord);
	}

	private normalize(word: string): string {
		return word.trim().toLowerCase();
	}

	private hydrateWordList() {
		for (const word of words) this.wordList.add(word);
	}
}
