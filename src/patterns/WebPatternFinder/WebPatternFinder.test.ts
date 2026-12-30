import { describe, expect, test, vi } from "vitest";
import type {
	EmailInferenceCandidate,
	EmailInferenceRequest,
	EmailInferenceResults,
} from "../../application";
import {
	VerificationResult,
	type DomainResult,
	type DomainSearchResults,
} from "../../domain";
import type {
	AggregatedEvidence,
	DomainAndPatternAggregator,
	PatternFrequencies,
} from "../../email-inference";
import type { InferredEmailConfidenceScorer } from "../../email-inference";
import { EmailPattern } from "../emailPatterns";
import type { WebSearchCollector } from "../../evidence";
import type { SMTPVerificationResult, SMTPVerifier } from "../../verification";
import { WebPatternFinder } from "./WebPatternFinder";

const MX_RECORDS = ["mx.example.com"];
const ACCEPTED: SMTPVerificationResult = {
	status: "accepted",
	code: 250,
	message: "mailbox accepted",
};

function domain(values: Partial<DomainResult> = {}): DomainResult {
	return {
		domain: "example.com",
		source: "https://example.com/contact",
		mxRecords: MX_RECORDS,
		domainConfidence: 90,
		catchAll: "unknown",
		count: 1,
		verificationResult: VerificationResult.Pass,
		...values,
	};
}
function searchResults(
	values: Partial<DomainSearchResults> = {},
): DomainSearchResults {
	return {
		domainResults: [domain()],
		patternMaps: new Map([
			["example.com", new Map([[EmailPattern.FirstNameDotLastName, 1]])],
		]),
		serpConducted: false,
		...values,
	};
}
function request(): EmailInferenceRequest {
	return {
		firstName: "Alice",
		lastName: "Smith",
		companyUrl: "https://example.com",
	};
}
function success(candidate: EmailInferenceCandidate): EmailInferenceResults {
	return {
		catchAll:
			candidate.catchAll === "conflicting" ? "unknown" : candidate.catchAll,
		confidence: candidate.domainConfidence,
		success: true,
		pattern: candidate.pattern,
		inferredEmail: candidate.email,
	};
}

function createFinder(
	evidence: unknown[] = [],
	aggregation: AggregatedEvidence = {
		domainObservations: new Map(),
		patternMaps: new Map(),
	},
) {
	const collect = vi.fn().mockResolvedValue(evidence);
	const aggregateEvidence = vi.fn().mockReturnValue(aggregation);
	const aggregatePatterns = vi.fn((maps: Map<string, PatternFrequencies>[]) => {
		const result = new Map<string, PatternFrequencies>();
		for (const map of maps)
			for (const [domainName, frequencies] of map) {
				const combined = result.get(domainName) ?? new Map(frequencies);
				if (!result.has(domainName)) result.set(domainName, combined);
				else
					for (const [pattern, count] of frequencies)
						combined.set(pattern, (combined.get(pattern) ?? 0) + count);
			}
		return result;
	});
	const verify = vi.fn().mockResolvedValue(ACCEPTED);
	const score = vi.fn((candidate: EmailInferenceCandidate) =>
		success(candidate),
	);
	const finder = new WebPatternFinder(
		{ collect } as unknown as WebSearchCollector,
		{
			aggregateEvidence,
			aggregatePatterns,
		} as unknown as DomainAndPatternAggregator,
		{ verify } as unknown as SMTPVerifier,
		{ scoreSingleCandidate: score } as unknown as InferredEmailConfidenceScorer,
	);
	return {
		finder,
		collect,
		aggregateEvidence,
		aggregatePatterns,
		verify,
		score,
	};
}

describe("WebPatternFinder", () => {
	test("passes the ranked shortlist and scores the combined frequencies for its domain", async () => {
		const top = domain({ domain: "higher-confidence.com" });
		const original = new Map<string, PatternFrequencies>([
			[top.domain, new Map([[EmailPattern.FirstNameDotLastName, 3]])],
		]);
		const web = new Map<string, PatternFrequencies>([
			[top.domain, new Map([[EmailPattern.FirstNameDotLastName, 2]])],
		]);
		const {
			finder,
			collect,
			aggregateEvidence,
			aggregatePatterns,
			verify,
			score,
		} = createFinder([{ email: "alice.smith@higher-confidence.com" }], {
			domainObservations: new Map(),
			patternMaps: web,
		});
		const result = await finder.findPatterns(
			searchResults({ domainResults: [top], patternMaps: original }),
			request(),
		);
		expect(result).toMatchObject({
			success: true,
			inferredEmail: "alice.smith@higher-confidence.com",
			pattern: EmailPattern.FirstNameDotLastName,
		});
		expect(collect).toHaveBeenCalledWith({
			companyUrl: "https://example.com",
			rankedDomains: [top],
		});
		expect(aggregateEvidence).toHaveBeenCalledWith(
			[{ email: "alice.smith@higher-confidence.com" }],
			"https://example.com",
		);
		expect(aggregatePatterns).toHaveBeenCalledWith([web, original]);
		expect(verify).toHaveBeenCalledWith(
			"alice.smith@higher-confidence.com",
			MX_RECORDS,
		);
		expect(score).toHaveBeenCalledWith(
			expect.objectContaining({ email: "alice.smith@higher-confidence.com" }),
			new Map([[EmailPattern.FirstNameDotLastName, 5]]),
		);
	});

	test("reuses existing domain maps when SERP was already conducted", async () => {
		const patterns: PatternFrequencies = new Map([
			[EmailPattern.FirstNameDotLastName, 3],
		]);
		const { finder, collect, aggregateEvidence, aggregatePatterns, score } =
			createFinder();
		await finder.findPatterns(
			searchResults({
				serpConducted: true,
				patternMaps: new Map([["example.com", patterns]]),
			}),
			request(),
		);
		expect(collect).not.toHaveBeenCalled();
		expect(aggregateEvidence).not.toHaveBeenCalled();
		expect(aggregatePatterns).not.toHaveBeenCalled();
		expect(score).toHaveBeenCalledWith(expect.anything(), patterns);
	});

	test("fails when a domain has no patterns", async () => {
		const { finder, collect } = createFinder();
		const result = await finder.findPatterns(
			searchResults({
				serpConducted: true,
				patternMaps: new Map([["example.com", new Map()]]),
			}),
			request(),
		);
		expect(result).toMatchObject({
			success: false,
			reason: expect.stringContaining("Could not retrieve a top pattern"),
		});
		expect(collect).not.toHaveBeenCalled();
	});

	test("fails when there is no catch-all eligible domain", async () => {
		const { finder, collect } = createFinder();
		const result = await finder.findPatterns(
			searchResults({
				serpConducted: true,
				domainResults: [domain({ catchAll: "not-catch-all" })],
			}),
			request(),
		);
		expect(result).toMatchObject({
			success: false,
			reason: expect.stringContaining("Could not retrieve domain result"),
		});
		expect(collect).not.toHaveBeenCalled();
	});

	test.each([false, true])(
		"returns failure when the scorer rejects (serpConducted: %s)",
		async (serpConducted) => {
			const { finder, score } = createFinder();
			score.mockReturnValue({
				success: false,
				reason: "score below threshold",
			});
			const result = await finder.findPatterns(
				searchResults({ serpConducted }),
				request(),
			);
			expect(result).toMatchObject({
				success: false,
				reason: expect.stringContaining("No suitable candidates found"),
			});
		},
	);

	test("preserves other domains' maps while merging evidence", async () => {
		const top = domain();
		const other = domain({ domain: "other.example" });
		const original = new Map<string, PatternFrequencies>([
			[top.domain, new Map([[EmailPattern.FirstNameDotLastName, 2]])],
			[other.domain, new Map([[EmailPattern.FirstName, 4]])],
		]);
		const web = new Map<string, PatternFrequencies>([
			[top.domain, new Map([[EmailPattern.FirstNameDotLastName, 3]])],
		]);
		const { finder, score } = createFinder([], {
			domainObservations: new Map(),
			patternMaps: web,
		});
		await finder.findPatterns(
			searchResults({ domainResults: [top, other], patternMaps: original }),
			request(),
		);
		expect(score).toHaveBeenCalledWith(
			{
				email: "alice.smith@example.com",
				pattern: EmailPattern.FirstNameDotLastName,
				smtpVerificationResult: ACCEPTED,
				catchAll: "unknown",
				domainConfidence: 90,
			},
			new Map([[EmailPattern.FirstNameDotLastName, 5]]),
		);
	});
});
