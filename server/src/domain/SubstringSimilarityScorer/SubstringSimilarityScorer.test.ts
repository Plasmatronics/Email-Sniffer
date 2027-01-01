import { describe, expect, test } from "vitest";
import { SubstringSimilarityScorer } from "./SubstringSimilarityScorer";

const scorer = new SubstringSimilarityScorer({
	minAllowableDomainLength: 3,
});

describe("SubstringSimilarityScorer", () => {
	test.each([
		["wonderlabs", "wonderlabs", 100],
		["x", "x", 100],
		["xy", "xyz", 0],
		["wonder", "wonderlabs", 60],
		["wonderlabs", "wonder", 60],
		["xyz", "wonderlabs", 0],
		["1199funds", "1199seiubenefits", 25],
	])(
		"scores substring overlap for %s against %s",
		(domainSLD, companyUrlSLD, expected) => {
			expect(scorer.calculateSubstringOverlap(domainSLD, companyUrlSLD)).toBe(
				expected,
			);
		},
	);

	test("returns 100 for equal strings shorter than the minimum length", () => {
		const shortScorer = new SubstringSimilarityScorer({
			minAllowableDomainLength: 3,
		});

		expect(shortScorer.calculateSubstringOverlap("xy", "xy")).toBe(100);
	});

	test("returns 0 for different strings shorter than the minimum length", () => {
		const shortScorer = new SubstringSimilarityScorer({
			minAllowableDomainLength: 3,
		});

		expect(shortScorer.calculateSubstringOverlap("xy", "xz")).toBe(0);
	});
});
