import { describe, expect, test } from "vitest";
import type { EmailEvidence } from "../../evidence/EmailEvidenceCollector";
import { DomainAndPatternAggregator } from "./DomainAndPatternAggregator";
import { EmailPattern } from "../../patterns";
import { VerificationResult } from "../../domain";

const COMPANY_URL = "https://www.example.com";

function createEvidence(
	values: Partial<EmailEvidence> & Pick<EmailEvidence, "email">,
): EmailEvidence {
	return {
		email: values.email,
		pattern: values.pattern ?? EmailPattern.FirstName,
		patternEligible: values.patternEligible ?? true,
		source: values.source ?? COMPANY_URL + "/contact",
	};
}

describe("DomainAndPatternAggregator", () => {
	test("combines domain and pattern results", () => {
		const aggregator = new DomainAndPatternAggregator();

		const result = aggregator.aggregateResults(
			[
				{
					patternFreq: new Map([[EmailPattern.FirstName, 2]]),
					domainResults: [
						{
							domain: "example.com",
							source: COMPANY_URL + "/contact",
							count: 2,
							domainConfidence: 50,
							mxRecords: [],
							catchAll: "unknown",
							verificationResult: VerificationResult.Fail,
						},
					],
				},
				{
					patternFreq: new Map([[EmailPattern.FirstName, 1]]),
					domainResults: [
						{
							domain: "example.com",
							source: COMPANY_URL + "/team",
							count: 1,
							domainConfidence: 100,
							mxRecords: ["mx.example.com"],
							catchAll: "not-catch-all",
							verificationResult: VerificationResult.Pass,
						},
					],
				},
			],
			COMPANY_URL,
		);

		expect(result).toEqual({
			patternFreq: new Map([[EmailPattern.FirstName, 3]]),
			domainResults: [
				{
					domain: "example.com",
					source: COMPANY_URL + "/contact",
					count: 3,
					domainConfidence: 100,
					mxRecords: ["mx.example.com"],
					catchAll: "not-catch-all",
					verificationResult: VerificationResult.Pass,
				},
			],
		});
	});

	test("keeps conflicting catch-all results sticky", () => {
		const aggregator = new DomainAndPatternAggregator();
		const domainResult = (catchAll: "catch-all" | "not-catch-all") => ({
			domain: "example.com",
			source: COMPANY_URL,
			count: 1,
			domainConfidence: 50,
			mxRecords: [],
			catchAll,
			verificationResult: VerificationResult.Fail,
		});

		const result = aggregator.aggregateResults(
			[
				{ patternFreq: new Map(), domainResults: [domainResult("catch-all")] },
				{
					patternFreq: new Map(),
					domainResults: [domainResult("not-catch-all")],
				},
				{ patternFreq: new Map(), domainResults: [domainResult("catch-all")] },
			],
			COMPANY_URL,
		);

		expect(result.domainResults[0].catchAll).toBe("conflicting");
	});

	test("aggregates evidence by domain with count and most trusted source", () => {
		const aggregator = new DomainAndPatternAggregator();

		const result = aggregator.aggregateEvidence(
			[
				createEvidence({
					email: "alice@example.com",
					source: COMPANY_URL + "/blog",
				}),
				createEvidence({
					email: "bob@example.com",
					source: COMPANY_URL + "/contact",
				}),
				createEvidence({
					email: "carol@other.example",
					source: "https://unrelated.example/results",
				}),
			],
			COMPANY_URL,
		);

		expect(result.domainObservations).toEqual(
			new Map([
				[
					"example.com",
					{
						domain: "example.com",
						source: COMPANY_URL + "/contact",
						count: 2,
					},
				],
				[
					"other.example",
					{
						domain: "other.example",
						source: "https://unrelated.example/results",
						count: 1,
					},
				],
			]),
		);
	});

	test("keeps latest source when source confidence ties", () => {
		const aggregator = new DomainAndPatternAggregator();

		const result = aggregator.aggregateEvidence(
			[
				createEvidence({
					email: "alice@example.com",
					source: COMPANY_URL + "/blog",
				}),
				createEvidence({
					email: "bob@example.com",
					source: COMPANY_URL + "/news",
				}),
			],
			COMPANY_URL,
		);

		expect(result.domainObservations.get("example.com")?.source).toBe(
			COMPANY_URL + "/news",
		);
	});

	test("counts unknown-pattern evidence without adding it to pattern frequencies", () => {
		const aggregator = new DomainAndPatternAggregator();

		const result = aggregator.aggregateEvidence(
			[
				createEvidence({
					email: "unknown@example.com",
					pattern: EmailPattern.Unknown,
				}),
				createEvidence({ email: "known@example.com" }),
			],
			COMPANY_URL,
		);

		expect(result.domainObservations.get("example.com")?.count).toBe(2);
		//@ts-expect-error Allow "Unknown" check for unit testing purposes
		expect(result.patternFreq.get(EmailPattern.Unknown)).toBeUndefined();
		expect(result.patternFreq.get(EmailPattern.FirstName)).toBe(1);
	});

	test("counts ineligible evidence for domain but not pattern frequency", () => {
		const aggregator = new DomainAndPatternAggregator();

		const result = aggregator.aggregateEvidence(
			[
				createEvidence({
					email: "privacy@example.com",
					pattern: EmailPattern.FirstName,
					patternEligible: false,
				}),
				createEvidence({ email: "alice@example.com" }),
			],
			COMPANY_URL,
		);

		expect(result.domainObservations.get("example.com")?.count).toBe(2);
		expect(result.patternFreq.get(EmailPattern.FirstName)).toBe(1);
	});

	test("skips evidence whose email has no extractable domain", () => {
		const aggregator = new DomainAndPatternAggregator();

		const result = aggregator.aggregateEvidence(
			[createEvidence({ email: "invalid-email" })],
			COMPANY_URL,
		);

		expect(result.domainObservations.size).toBe(0);
	});

	test("combines domain observations into domain results and chooses the more trusted source", () => {
		const aggregator = new DomainAndPatternAggregator();
		const result = aggregator.aggregateResults(
			[
				{
					patternFreq: new Map(),
					domainResults: [
						{
							domain: "example.com",
							source: COMPANY_URL + "/blog",
							count: 2,
							domainConfidence: 60,
							mxRecords: [],
							catchAll: "unknown",
							verificationResult: VerificationResult.Fail,
						},
					],
				},
				{
					patternFreq: new Map(),
					domainResults: [
						{
							domain: "example.com",
							source: COMPANY_URL + "/contact",
							count: 1,
							domainConfidence: 75,
							mxRecords: ["mx.example.com"],
							catchAll: "unknown",
							verificationResult: VerificationResult.Pass,
						},
					],
				},
			],
			COMPANY_URL,
		);

		expect(result.domainResults[0]).toMatchObject({
			domain: "example.com",
			source: COMPANY_URL + "/contact",
			count: 3,
			domainConfidence: 75,
			mxRecords: ["mx.example.com"],
			verificationResult: VerificationResult.Pass,
		});
	});

	test("sums repeated pattern frequencies across aggregation results", () => {
		const aggregator = new DomainAndPatternAggregator();
		const result = aggregator.aggregateResults(
			[
				{
					patternFreq: new Map([[EmailPattern.FirstName, 2]]),
					domainResults: [],
				},
				{
					patternFreq: new Map([
						[EmailPattern.FirstName, 3],
						[EmailPattern.LastName, 1],
					]),
					domainResults: [],
				},
			],
			COMPANY_URL,
		);

		expect(result.patternFreq).toEqual(
			new Map([
				[EmailPattern.FirstName, 5],
				[EmailPattern.LastName, 1],
			]),
		);
	});
});
