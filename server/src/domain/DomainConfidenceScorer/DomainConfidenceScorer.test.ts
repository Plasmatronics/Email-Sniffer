import { describe, expect, test, vi } from "vitest";
import {
	domainConfidenceScorerConfig,
	substringSimilarityScorerConfig,
} from "../../config";
import {
	DomainScorerWeights,
	VerificationResult,
} from "./DomainConfidenceScorer.types";
import { DomainConfidenceScorer } from "./DomainConfidenceScorer";
import { SubstringSimilarityScorer } from "../SubstringSimilarityScorer";

const COMPANY_URL = "https://www.wonderlabs.com";
const SOURCE_WEIGHTS = {
	sourceWeight: 1,
	frequencyWeight: 0,
	substringWeight: 0,
	mxWeight: 0,
};
const SUBSTRING_WEIGHTS = {
	sourceWeight: 0,
	frequencyWeight: 0,
	substringWeight: 1,
	mxWeight: 0,
};
const FREQUENCY_WEIGHTS = {
	sourceWeight: 0,
	frequencyWeight: 1,
	substringWeight: 0,
	mxWeight: 0,
};

interface ScorerOptions {
	source?: string;
	domain?: string;
	companyUrl?: string;
	timesEncountered?: number;
	totalDomainEncounters?: number;
	weights?: DomainScorerWeights;
	mxRecordsExist?: boolean;
	passingScore?: number;
	substringSimilarityScorer?: SubstringSimilarityScorer;
}

function scoreDomain({
	source = COMPANY_URL + "/contact",
	domain = "wonder.com",
	companyUrl = COMPANY_URL,
	timesEncountered = 1,
	totalDomainEncounters = 1,
	mxRecordsExist = false,
	weights = domainConfidenceScorerConfig.weights,
	passingScore = domainConfidenceScorerConfig.passingScore,
	substringSimilarityScorer = new SubstringSimilarityScorer(
		substringSimilarityScorerConfig,
	),
}: ScorerOptions = {}) {
	return new DomainConfidenceScorer(substringSimilarityScorer, {
		weights,
		passingScore,
	}).scoreDomain(
		source,
		domain,
		companyUrl,
		timesEncountered,
		totalDomainEncounters,
		mxRecordsExist,
	);
}

describe("DomainConfidenceScorer", () => {
	test("delegates substring overlap and weights the returned score", () => {
		const calculateSubstringOverlap = vi
			.fn<SubstringSimilarityScorer["calculateSubstringOverlap"]>()
			.mockReturnValue(60);
		const substringSimilarityScorer = {
			calculateSubstringOverlap,
		} as unknown as SubstringSimilarityScorer;
		const result = scoreDomain({
			domain: "wonder.com",
			companyUrl: COMPANY_URL,
			weights: SUBSTRING_WEIGHTS,
			passingScore: 60,
			substringSimilarityScorer,
		});

		expect(calculateSubstringOverlap).toHaveBeenCalledWith(
			"wonder",
			"wonderlabs",
		);
		expect(result.domainConfidence).toBe(60);
		expect(result.verificationResult).toBe(VerificationResult.Pass);
	});

	test.each([
		[10, VerificationResult.Fail],
		[40, VerificationResult.Pass],
	])(
		"applies the default configuration to %s/40 encounters",
		(timesEncountered, expected) => {
			expect(
				scoreDomain({
					source: "https://unrelated.example/contact",
					domain: "wonderlabs.com",
					timesEncountered,
					totalDomainEncounters: 40,
				}).verificationResult,
			).toBe(expected);
		},
	);

	test.each([
		["wonderlabs.com", 60],
		["wonderlab.com", 54],
	])(
		"awards %s substring similarity under the configured weights",
		(domain, expected) => {
			expect(
				scoreDomain({
					source: "https://unrelated.example/contact",
					domain,
					timesEncountered: 0,
					totalDomainEncounters: 0,
					mxRecordsExist: false,
				}),
			).toEqual({
				domain,
				domainConfidence: expected,
				verificationResult: VerificationResult.Fail,
			});
		},
	);

	test("MX evidence lets an exact SLD match pass the threshold", () => {
		expect(
			scoreDomain({
				source: "https://unrelated.example/contact",
				domain: "wonderlabs.com",
				timesEncountered: 0,
				totalDomainEncounters: 0,
				mxRecordsExist: true,
			}),
		).toEqual({
			domain: "wonderlabs.com",
			domainConfidence: 74,
			verificationResult: VerificationResult.Pass,
		});
	});

	test.each([
		["/contact", 100],
		["/privacy", 90],
		["/terms", 80],
		["/support", 70],
		["/press", 60],
		["/blog", 30],
		["/company/contact", 100],
		["/blog/contact", 100],
		["", 30],
		["/products", 30],
	])("scores company source path %s", (path, expected) => {
		expect(
			scoreDomain({
				source: COMPANY_URL + path,
				domain: "unrelateddomain.com",
				weights: SOURCE_WEIGHTS,
			}).domainConfidence,
		).toBe(expected);
	});

	test.each([
		["https://wonderlabs.com/contact", COMPANY_URL],
		[COMPANY_URL + "/contact", "https://wonderlabs.com"],
		["wonderlabs.com/contact", "wonderlabs.com"],
		["//www.wonderlabs.com/contact", "wonderlabs.com"],
	])("normalizes source %s against company %s", (source, companyUrl) => {
		expect(
			scoreDomain({
				source,
				companyUrl,
				domain: "acme.com",
				weights: SOURCE_WEIGHTS,
			}).domainConfidence,
		).toBe(100);
	});

	test.each([
		"https://unrelated.example/contact",
		"https://other.wonderlabs.com/contact",
		"not-a-valid-url",
		"",
	])("awards no source contribution for %s", (source) => {
		expect(
			scoreDomain({ source, weights: SOURCE_WEIGHTS }).domainConfidence,
		).toBe(0);
	});

	test("preserves substring evidence when the source URL is malformed", () => {
		expect(
			scoreDomain({
				source: "not-a-valid-url",
				domain: "wonderlabs.com",
				weights: SUBSTRING_WEIGHTS,
			}),
		).toEqual({
			domain: "wonderlabs.com",
			domainConfidence: 100,
			verificationResult: VerificationResult.Pass,
		});
	});

	test.each([
		{ domain: "not-a-domain" },
		{ domain: "" },
		{ companyUrl: "not-a-valid-url" },
		{ companyUrl: "" },
	])("fails invalid candidate or company input: %j", (options) => {
		expect(scoreDomain({ ...options, passingScore: 0 })).toEqual({
			domain: options.domain ?? "wonder.com",
			domainConfidence: 0,
			verificationResult: VerificationResult.Fail,
		});
	});

	test.each([
		[0, 1, 0],
		[1, 1, 61],
		[3, 4, 83],
		[6, 8, 90],
		[10, 40, 4],
		[20, 40, 50],
		[30, 40, 95],
		[40, 40, 99],
		[10, 10, 94],
	])(
		"scores %s encounters out of %s",
		(timesEncountered, totalDomainEncounters, expected) => {
			expect(
				scoreDomain({
					timesEncountered,
					totalDomainEncounters,
					weights: FREQUENCY_WEIGHTS,
				}).domainConfidence,
			).toBeCloseTo(expected, 5);
		},
	);

	test("Poor confidence result from poor overlap and frequency scores", () => {
		const result = scoreDomain({
			domain: "1199funds.org",
			companyUrl: "www.1199seiubenefits.org",
			source: "https://www.1199seiubenefits.org/contact",
			timesEncountered: 16,
			totalDomainEncounters: 40,
			mxRecordsExist: true,
		});

		expect(result.domainConfidence).toBe(43);
		expect(result.verificationResult).toBe(VerificationResult.Fail);
	});

	test.each([
		[-1, 1],
		[2, 1],
		[1, 0],
		[0, 0],
		[0, -1],
		[0.5, 1],
		[1, 1.5],
		[NaN, 1],
		[1, NaN],
		[Infinity, 1],
		[1, Infinity],
	])(
		"ignores invalid encounter counts %s/%s",
		(timesEncountered, totalDomainEncounters) => {
			expect(
				scoreDomain({
					timesEncountered,
					totalDomainEncounters,
					weights: FREQUENCY_WEIGHTS,
				}).domainConfidence,
			).toBe(0);
		},
	);

	test("retains other contributions when frequency counts are invalid", () => {
		expect(
			scoreDomain({
				timesEncountered: 2,
				totalDomainEncounters: 1,
			}).domainConfidence,
		).toBe(46);
	});

	test.each([
		[60, VerificationResult.Pass],
		[61, VerificationResult.Fail],
	])(
		"uses passing threshold %s for a score of 60",
		(passingScore, expected) => {
			expect(
				scoreDomain({ weights: SUBSTRING_WEIGHTS, passingScore })
					.verificationResult,
			).toBe(expected);
		},
	);

	test("clamps a negative passing score to zero", () => {
		expect(
			scoreDomain({
				source: "https://unrelated.example",
				passingScore: -1,
				weights: SOURCE_WEIGHTS,
			}).verificationResult,
		).toBe(VerificationResult.Pass);
	});

	test("clamps a passing score above 100 to 100", () => {
		expect(
			scoreDomain({ passingScore: 101, weights: SOURCE_WEIGHTS })
				.verificationResult,
		).toBe(VerificationResult.Pass);
	});

	test("normalizes percentage weights before combining evidence", () => {
		expect(scoreDomain().domainConfidence).toBe(56);
	});

	test("adds MX confidence when MX records exist", () => {
		expect(
			scoreDomain({
				domain: "1199funds.org",
				companyUrl: "www.1199seiubenefits.org",
				source: "www.1199seiubenefits.org/contact",
				timesEncountered: 40,
				totalDomainEncounters: 40,
				mxRecordsExist: true,
				weights: domainConfidenceScorerConfig.weights,
			}).domainConfidence,
		).toBe(55);
	});

	test("does not add MX confidence when no MX records exist", () => {
		expect(
			scoreDomain({
				domain: "1199funds.org",
				companyUrl: "www.1199seiubenefits.org",
				source: "www.1199seiubenefits.org/contact",
				timesEncountered: 40,
				totalDomainEncounters: 40,
				mxRecordsExist: false,
				weights: domainConfidenceScorerConfig.weights,
			}).domainConfidence,
		).toBe(41);
	});

	test("caps a rounded score at 100", () => {
		expect(
			scoreDomain({
				timesEncountered: 40,
				totalDomainEncounters: 40,
				weights: FREQUENCY_WEIGHTS,
			}).domainConfidence,
		).toBe(99);
	});

	test.each([
		{
			sourceWeight: 20,
			frequencyWeight: 20,
			substringWeight: 20,
			mxWeight: 41,
		},
		{ sourceWeight: -1, frequencyWeight: 1, substringWeight: 1, mxWeight: 1 },
		{ sourceWeight: NaN, frequencyWeight: 0, substringWeight: 1, mxWeight: 99 },
		{
			sourceWeight: Infinity,
			frequencyWeight: 0,
			substringWeight: 1,
			mxWeight: 99,
		},
	])("rejects invalid weights %j", (weights) => {
		expect(
			() =>
				new DomainConfidenceScorer(
					new SubstringSimilarityScorer(substringSimilarityScorerConfig),
					{
						...domainConfidenceScorerConfig,
						weights,
					},
				),
		).toThrow();
	});
});
