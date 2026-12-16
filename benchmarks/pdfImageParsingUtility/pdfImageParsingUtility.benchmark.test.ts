import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { resolve } from "node:path";
import {
	DEFAULT_WEBSITE_FETCHER_CONFIG,
	DocumentClamper,
	EmailExtractor,
	PDFParserStrategy,
	PlaywrightWebsiteFetcher,
	SerpClient,
	TextChunker,
	WebSearcher,
} from "../../src";
import { loadEnv, webSearcherConfig } from "../../src/config";
import { extractDomain } from "../../src/utils";
import {
	goldenDataSet,
	GoldenEntry,
	hydrateCheckpointMap,
	log,
	saveCheckpoint,
} from "../setup";
import { PdfImageParsingUtility } from "./PdfImageParsingUtility";

export interface PdfResultSummary {
	url: string;
	pageCount: number;
	imagePageCount: number;
	usefulImageCount: number;
	textDensityPerPage: number[];
	averageTextDensity: number;
	error?: string;
}

interface CaseSummary {
	companyUrl: string;
	searchQuery: string;
	pdfResults: PdfResultSummary[];
	ocrCandidate: boolean;
}

const logPath = resolve(__dirname, "benchmark.log");
const checkpointPath = resolve(__dirname, "checkpoint.jsonl");
const maxAverageTextDensityForOcr = 20;

describe("PDF image parsing utility benchmark", () => {
	let fetcher: PlaywrightWebsiteFetcher | undefined;
	let webSearcher: WebSearcher | undefined;
	const checkpointMap: Record<string, boolean> = {};
	let ocrCandidates = 0;
	let completedCases = 0;

	beforeAll(async () => {
		try {
			hydrateCheckpointMap(checkpointMap, checkpointPath);
			const { apiKey } = loadEnv();
			if (!apiKey) throw new Error("SERP_API_KEY is required");

			fetcher = await PlaywrightWebsiteFetcher.createFetcher({});
			webSearcher = new WebSearcher(new SerpClient(apiKey), {
				queryAddons: ["contact filetype:pdf"],
			});
			log(
				`--------------------${new Date().toISOString()}--------------------`,
				logPath,
			);
		} catch (err: unknown) {
			throw new Error(
				`Error during test initialization: ${err instanceof Error ? err.message : "An unknown error has occurred"}`,
				{ cause: err },
			);
		}
	});

	test.each([...goldenDataSet.entries()])(
		"evaluates PDF results for %s",
		async (companyUrl: string, entry: GoldenEntry) => {
			if (!fetcher || !webSearcher)
				throw new Error("PDF benchmark dependencies were not initialized");

			const checkpointKey = `pdf-image-parsing-${companyUrl}`;
			if (checkpointKey in checkpointMap) {
				completedCases++;
				if (checkpointMap[checkpointKey]) ocrCandidates++;
				return;
			}

			const domain = extractDomain(entry.goldenResults[0] ?? "");
			if (!domain)
				throw new Error(`Could not extract a domain from ${companyUrl}`);

			//can assume weve found domain since we benchmarked this ocurring over 95% of the time
			const searchQuery = `@${domain}`;
			log(`Case Start: [${companyUrl}] [query=${searchQuery}]`, logPath);

			const searchResults = await webSearcher.fetchResults(
				searchQuery,
				webSearcherConfig.numPagesToSearch,
			);
			const pdfUrls = [
				...new Set(
					searchResults
						.map((result) => result.link)
						.filter((link) => /\.pdf(?:[?#]|$)/i.test(link)),
				),
			];

			//use utility benchmark class similar PDFParser but gives image and page info too
			const imageParsingUtility = new PdfImageParsingUtility();
			const pdfResults: PdfResultSummary[] = [];

			for (const pdfUrl of pdfUrls) {
				try {
					const fetched = await fetcher.fetch(
						pdfUrl,
						DEFAULT_WEBSITE_FETCHER_CONFIG,
					);
					const imageInspection = await imageParsingUtility.inspect(
						fetched.data,
					);

					pdfResults.push({
						url: pdfUrl,
						...imageInspection,
					});
				} catch (err: unknown) {
					pdfResults.push({
						url: pdfUrl,
						pageCount: 0,
						imagePageCount: 0,
						usefulImageCount: 0,
						textDensityPerPage: [],
						averageTextDensity: 0,
						error: err instanceof Error ? err.message : String(err),
					});
				}
			}

			const ocrCandidate = pdfResults.some(
				(result) =>
					result.averageTextDensity <= maxAverageTextDensityForOcr &&
					result.usefulImageCount > 0 &&
					!result.error,
			);
			const summary: CaseSummary = {
				companyUrl,
				searchQuery,
				pdfResults,
				ocrCandidate,
			};

			completedCases++;
			if (ocrCandidate) ocrCandidates++;
			log(
				[
					`Case Result: [${companyUrl}]`,
					`  PDFs considered: ${pdfUrls.length}`,
					`  OCR candidate: ${ocrCandidate ? "YES" : "NO"}`,
					`  PDF details: ${JSON.stringify(pdfResults)}`,
					"",
				].join("\n"),
				logPath,
			);
			saveCheckpoint(
				"pdf-image-parsing",
				companyUrl,
				ocrCandidate,
				checkpointPath,
			);
			checkpointMap[checkpointKey] = ocrCandidate;

			expect(summary).toBeDefined();
		},
		150_000,
	);

	afterAll(async () => {
		log(
			[
				`##### PDF Image Parsing Utility Summary #####`,
				`  Cases completed: ${completedCases}/${goldenDataSet.size}`,
				`  Potential OCR candidates: ${ocrCandidates}/${goldenDataSet.size}`,
				"",
			].join("\n"),
			logPath,
		);
		console.info(
			`PDF image parsing utility: ${ocrCandidates}/${goldenDataSet.size} cases are potential OCR candidates`,
		);
		if (fetcher) await fetcher.close();
	});
});
