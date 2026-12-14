import { describe, expect, test, vi } from "vitest";
import type { DomainResult } from "../../application/EmailGenerator";
import type {
	DomainAndPatternAggregation,
	DomainResultAndPatternAggregator,
} from "../../email-inference/DomainResultAndPatternAggregator";
import type {
	CompanyWebsiteCollector,
	EmailEvidence,
	WebSearchCollector,
} from "../../evidence/EmailEvidenceCollector";
import { DomainFinder } from "./DomainFinder";

const COMPANY_URL = "https://example.com";

function createDomain(
	domain: string,
	domainConfidence: number,
	count: number,
): DomainResult {
	return {
		domain,
		domainConfidence,
		count,
		catchAll: "unknown",
		mxRecords: [`mx.${domain}`],
	};
}

function createEvidence(source: string): EmailEvidence {
	return {
		source,
		domainConfidence: 100,
	} as EmailEvidence;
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
	} as unknown as DomainResultAndPatternAggregator;

	return {
		finder: new DomainFinder(
			companyWebsiteCollector,
			aggregator,
			webSearchCollector,
			{ numDomainsToReturn: 2 },
		),
		companyWebsiteCollector,
		webSearchCollector,
		aggregator,
	};
}

function aggregation(
	domainResults: DomainResult[],
): DomainAndPatternAggregation {
	return {
		domainResults,
		patternFreq: new Map(),
	};
}

describe("DomainFinder", () => {
	test("returns website results without performing a SERP search", async () => {
		const { finder, companyWebsiteCollector, webSearchCollector, aggregator } =
			createFinder();
		const websiteEvidence = [createEvidence(`${COMPANY_URL}/contact`)];
		const websiteAggregation = aggregation([
			createDomain("example.com", 90, 2),
		]);
		vi.mocked(companyWebsiteCollector.collect).mockResolvedValue(
			websiteEvidence,
		);
		vi.mocked(aggregator.aggregateEvidence).mockResolvedValue(
			websiteAggregation,
		);

		await expect(finder.findDomains(COMPANY_URL)).resolves.toEqual({
			...websiteAggregation,
			serpConducted: false,
		});
		expect(webSearchCollector.collect).not.toHaveBeenCalled();
	});

	test("falls back to SERP when website evidence has no domains", async () => {
		const { finder, companyWebsiteCollector, webSearchCollector, aggregator } =
			createFinder();
		const websiteEvidence = [createEvidence(`${COMPANY_URL}/contact`)];
		const searchEvidence = [createEvidence("https://search.example/result")];
		const searchAggregation = aggregation([createDomain("example.com", 80, 1)]);
		vi.mocked(companyWebsiteCollector.collect).mockResolvedValue(
			websiteEvidence,
		);
		vi.mocked(webSearchCollector.collect).mockResolvedValue(searchEvidence);
		vi.mocked(aggregator.aggregateEvidence)
			.mockResolvedValueOnce(aggregation([]))
			.mockResolvedValueOnce(searchAggregation);

		await expect(finder.findDomains(COMPANY_URL)).resolves.toEqual({
			...searchAggregation,
			serpConducted: true,
		});
		expect(webSearchCollector.collect).toHaveBeenCalledWith({
			companyUrl: COMPANY_URL,
		});
	});

	test("ranks domains by confidence and limits the returned results", async () => {
		const { finder, companyWebsiteCollector, aggregator } = createFinder();
		const domains = [
			createDomain("low.example.com", 40, 10),
			createDomain("high.example.com", 90, 1),
			createDomain("medium.example.com", 70, 5),
		];
		vi.mocked(companyWebsiteCollector.collect).mockResolvedValue([]);
		vi.mocked(aggregator.aggregateEvidence).mockResolvedValue(
			aggregation(domains),
		);

		await expect(finder.findDomains(COMPANY_URL)).resolves.toMatchObject({
			domainResults: [domains[1], domains[2]],
		});
	});

	test("wraps failures when both discovery sources fail", async () => {
		const { finder, companyWebsiteCollector, webSearchCollector } =
			createFinder();
		const websiteError = new Error("crawler unavailable");
		const searchError = new Error("search unavailable");
		vi.mocked(companyWebsiteCollector.collect).mockRejectedValue(websiteError);
		vi.mocked(webSearchCollector.collect).mockRejectedValue(searchError);

		await expect(finder.findDomains(COMPANY_URL)).rejects.toMatchObject({
			message: "Failed to find domain information",
			cause: searchError,
		});
	});
});
