import { describe, expect, test, vi } from "vitest";
import type {
	AggregatedEvidence,
	DomainAndPatternAggregator,
} from "../../email-inference/DomainAndPatternAggregator";
import type {
	CompanyWebsiteCollector,
	EmailEvidence,
	WebSearchCollector,
} from "../../evidence/EmailEvidenceCollector";
import type { MXRecordRetriever } from "../../verification";
import type { DomainConfidenceScorer } from "../DomainConfidenceScorer";
import { VerificationResult } from "../DomainConfidenceScorer";
import { DomainFinder } from "./DomainFinder";
import { EmailPattern } from "../../patterns";

const COMPANY_URL = "https://example.com";

function createEvidence(source: string): EmailEvidence {
	return {
		email: "alice@example.com",
		pattern: EmailPattern.FirstName,
		patternEligible: true,
		source,
	};
}

function observation(
	domain: string,
	count: number,
	source = COMPANY_URL + "/contact",
) {
	return { domain, count, source };
}

function createFinder() {
	const companyWebsiteCollector = {
		collect: vi.fn(),
	} as unknown as CompanyWebsiteCollector;
	const webSearchCollector = {
		collect: vi.fn(),
	} as unknown as WebSearchCollector;
	const aggregator = {
		aggregateEvidence: vi.fn(),
	} as unknown as DomainAndPatternAggregator;
	const mxRecordRetriever = {
		findMXRecords: vi.fn(),
	} as unknown as MXRecordRetriever;
	const domainConfidenceScorer = {
		scoreDomain: vi.fn().mockReturnValue({
			domainConfidence: 90,
			verificationResult: VerificationResult.Pass,
		}),
	} as unknown as DomainConfidenceScorer;

	return {
		finder: new DomainFinder(
			companyWebsiteCollector,
			aggregator,
			webSearchCollector,
			mxRecordRetriever,
			domainConfidenceScorer,
			{ numDomainsToReturn: 2 },
		),
		companyWebsiteCollector,
		webSearchCollector,
		aggregator,
		mxRecordRetriever,
		domainConfidenceScorer,
	};
}

function aggregation(
	domainObservations: ReturnType<typeof observation>[],
): AggregatedEvidence {
	return {
		patternFreq: new Map(),
		domainObservations: new Map(
			domainObservations.map((item) => [item.domain, item]),
		),
	};
}

describe("DomainFinder", () => {
	test("returns website results without performing a SERP search", async () => {
		const {
			finder,
			companyWebsiteCollector,
			webSearchCollector,
			aggregator,
			mxRecordRetriever,
		} = createFinder();
		vi.mocked(companyWebsiteCollector.collect).mockResolvedValue([
			createEvidence(COMPANY_URL + "/contact"),
		]);
		vi.mocked(aggregator.aggregateEvidence).mockReturnValue(
			aggregation([observation("example.com", 2)]),
		);
		vi.mocked(mxRecordRetriever.findMXRecords).mockResolvedValue([
			"mx.example.com",
		]);

		await expect(finder.findDomains(COMPANY_URL)).resolves.toMatchObject({
			serpConducted: false,
			domainResults: [
				{
					domain: "example.com",
					count: 2,
					source: COMPANY_URL + "/contact",
					mxRecords: ["mx.example.com"],
					domainConfidence: 90,
					verificationResult: VerificationResult.Pass,
				},
			],
			remainingDomainResults: [],
		});
		expect(webSearchCollector.collect).not.toHaveBeenCalled();
		expect(aggregator.aggregateEvidence).toHaveBeenCalledWith(
			[createEvidence(COMPANY_URL + "/contact")],
			COMPANY_URL,
		);
		expect(mxRecordRetriever.findMXRecords).toHaveBeenCalledWith("example.com");
	});

	test("falls back to SERP when website evidence produces no domains", async () => {
		const {
			finder,
			companyWebsiteCollector,
			webSearchCollector,
			aggregator,
			mxRecordRetriever,
		} = createFinder();
		const searchEvidence = [createEvidence("https://search.example/result")];
		vi.mocked(companyWebsiteCollector.collect).mockResolvedValue([]);
		vi.mocked(webSearchCollector.collect).mockResolvedValue(searchEvidence);
		vi.mocked(aggregator.aggregateEvidence)
			.mockReturnValueOnce(aggregation([]))
			.mockReturnValueOnce(
				aggregation([observation("example.com", 1, searchEvidence[0].source)]),
			);
		vi.mocked(mxRecordRetriever.findMXRecords).mockResolvedValue([
			"mx.example.com",
		]);

		await expect(finder.findDomains(COMPANY_URL)).resolves.toMatchObject({
			serpConducted: true,
			domainResults: [{ domain: "example.com" }],
		});
		expect(webSearchCollector.collect).toHaveBeenCalledWith({
			companyUrl: COMPANY_URL,
		});
		expect(aggregator.aggregateEvidence).toHaveBeenNthCalledWith(
			2,
			searchEvidence,
			COMPANY_URL,
		);
	});

	test("falls back to SERP when website domains are all unpassable", async () => {
		const {
			finder,
			companyWebsiteCollector,
			webSearchCollector,
			aggregator,
			mxRecordRetriever,
			domainConfidenceScorer,
		} = createFinder();
		const websiteEvidence = [createEvidence(COMPANY_URL + "/contact")];
		const searchEvidence = [createEvidence("https://search.example/result")];
		vi.mocked(companyWebsiteCollector.collect).mockResolvedValue(
			websiteEvidence,
		);
		vi.mocked(webSearchCollector.collect).mockResolvedValue(searchEvidence);
		vi.mocked(aggregator.aggregateEvidence)
			.mockReturnValueOnce(aggregation([observation("weak.example", 1)]))
			.mockReturnValueOnce(aggregation([observation("strong.example", 1)]));
		vi.mocked(mxRecordRetriever.findMXRecords).mockResolvedValue([]);
		vi.mocked(domainConfidenceScorer.scoreDomain)
			.mockReturnValueOnce({
				domainConfidence: 40,
				verificationResult: VerificationResult.Fail,
			})
			.mockReturnValueOnce({
				domainConfidence: 85,
				verificationResult: VerificationResult.Pass,
			});

		await expect(finder.findDomains(COMPANY_URL)).resolves.toMatchObject({
			serpConducted: true,
			domainResults: [
				{
					domain: "strong.example",
					verificationResult: VerificationResult.Pass,
				},
			],
		});
		expect(aggregator.aggregateEvidence).toHaveBeenCalledTimes(2);
		expect(aggregator.aggregateEvidence).toHaveBeenNthCalledWith(
			2,
			[...searchEvidence, ...websiteEvidence],
			COMPANY_URL,
		);
	});

	test("fails when neither website nor SERP finds a passable domain", async () => {
		const {
			finder,
			companyWebsiteCollector,
			webSearchCollector,
			aggregator,
			mxRecordRetriever,
			domainConfidenceScorer,
		} = createFinder();
		const searchEvidence = [createEvidence("https://search.example/result")];
		vi.mocked(companyWebsiteCollector.collect).mockResolvedValue([
			createEvidence(COMPANY_URL + "/contact"),
		]);
		vi.mocked(webSearchCollector.collect).mockResolvedValue(searchEvidence);
		vi.mocked(aggregator.aggregateEvidence).mockReturnValue(
			aggregation([observation("weak.example", 1)]),
		);
		vi.mocked(mxRecordRetriever.findMXRecords).mockResolvedValue([]);
		vi.mocked(domainConfidenceScorer.scoreDomain).mockReturnValue({
			domainConfidence: 40,
			verificationResult: VerificationResult.Fail,
		});

		await expect(finder.findDomains(COMPANY_URL)).rejects.toMatchObject({
			message: "Failed to find domain information",
			cause: expect.objectContaining({
				message: expect.stringContaining(
					"Unable to retrieve any passing domain results",
				),
			}),
		});
		expect(webSearchCollector.collect).toHaveBeenCalledWith({
			companyUrl: COMPANY_URL,
		});
	});

	test("ranks scored results and returns the remainder separately", async () => {
		const {
			finder,
			companyWebsiteCollector,
			aggregator,
			mxRecordRetriever,
			domainConfidenceScorer,
		} = createFinder();
		const domains = [
			observation("low.example.com", 10),
			observation("high.example.com", 1),
			observation("medium.example.com", 5),
		];
		vi.mocked(companyWebsiteCollector.collect).mockResolvedValue([
			createEvidence(COMPANY_URL + "/contact"),
		]);
		vi.mocked(aggregator.aggregateEvidence).mockReturnValue(
			aggregation(domains),
		);
		vi.mocked(mxRecordRetriever.findMXRecords).mockImplementation(
			async (domain) => (domain === "low.example.com" ? [] : ["mx." + domain]),
		);
		vi.mocked(domainConfidenceScorer.scoreDomain).mockImplementation(
			(_source, domain) => ({
				domain,
				domainConfidence:
					domain === "high.example.com"
						? 90
						: domain === "medium.example.com"
							? 70
							: 40,
				verificationResult: VerificationResult.Pass,
			}),
		);

		const result = await finder.findDomains(COMPANY_URL);
		expect(result.domainResults.map(({ domain }) => domain)).toEqual([
			"high.example.com",
			"medium.example.com",
		]);
		expect(result.remainingDomainResults.map(({ domain }) => domain)).toEqual([
			"low.example.com",
		]);
		expect(domainConfidenceScorer.scoreDomain).toHaveBeenCalledWith(
			COMPANY_URL + "/contact",
			"low.example.com",
			COMPANY_URL,
			10,
			16,
			false,
		);
	});

	test("keeps a domain when its MX lookup fails and scores it without MX records", async () => {
		const {
			finder,
			companyWebsiteCollector,
			aggregator,
			mxRecordRetriever,
			domainConfidenceScorer,
		} = createFinder();
		vi.mocked(companyWebsiteCollector.collect).mockResolvedValue([
			createEvidence(COMPANY_URL + "/contact"),
		]);
		vi.mocked(aggregator.aggregateEvidence).mockReturnValue(
			aggregation([observation("example.com", 1)]),
		);
		vi.mocked(mxRecordRetriever.findMXRecords).mockRejectedValue(
			new Error("DNS unavailable"),
		);

		await expect(finder.findDomains(COMPANY_URL)).resolves.toMatchObject({
			domainResults: [{ domain: "example.com", mxRecords: [] }],
		});
		expect(domainConfidenceScorer.scoreDomain).toHaveBeenCalledWith(
			expect.any(String),
			"example.com",
			COMPANY_URL,
			1,
			1,
			false,
		);
	});

	test("wraps failures when both discovery sources fail", async () => {
		const { finder, companyWebsiteCollector, webSearchCollector } =
			createFinder();
		const searchError = new Error("search unavailable");
		vi.mocked(companyWebsiteCollector.collect).mockRejectedValue(
			new Error("crawler unavailable"),
		);
		vi.mocked(webSearchCollector.collect).mockRejectedValue(searchError);

		await expect(finder.findDomains(COMPANY_URL)).rejects.toMatchObject({
			message: "Failed to find domain information",
			cause: searchError,
		});
	});
});
