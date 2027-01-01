export interface SubstringSimilarityScorerConfig {
	minAllowableDomainLength: number;
}

const MAX_SCORE = 100;
export class SubstringSimilarityScorer {
	constructor(private config: SubstringSimilarityScorerConfig) {}

	calculateSubstringOverlap(domainSLD: string, companyUrlSLD: string): number {
		const shorterStr =
			companyUrlSLD.length > domainSLD.length ? domainSLD : companyUrlSLD;
		const longerStr =
			companyUrlSLD.length > domainSLD.length ? companyUrlSLD : domainSLD;
		if (shorterStr.length < this.config.minAllowableDomainLength) {
			return shorterStr === longerStr ? MAX_SCORE : 0;
		}

		return this.findLongestCommonSubstringPercentage(shorterStr, longerStr);
	}

	private findLongestCommonSubstringPercentage(
		shorterStr: string,
		longerStr: string,
	): number {
		const cache: Record<string, number> = {};
		let maxOverlap = 0;

		const dfs = (shortCursor: number, longCursor: number): number => {
			if (shortCursor === shorterStr.length || longCursor === longerStr.length)
				return 0;

			const key = `${shortCursor}-${longCursor}`;
			if (key in cache) return cache[key]!;

			let curOverlap = 0;

			if (shorterStr[shortCursor] === longerStr[longCursor])
				curOverlap = 1 + dfs(shortCursor + 1, longCursor + 1);

			maxOverlap = Math.max(maxOverlap, curOverlap);
			cache[key] = curOverlap;

			return curOverlap;
		};

		for (let shortCursor = 0; shortCursor < shorterStr.length; shortCursor++) {
			for (let longCursor = 0; longCursor < longerStr.length; longCursor++) {
				dfs(shortCursor, longCursor);
			}
		}

		return (maxOverlap / longerStr.length) * 100;
	}
}
