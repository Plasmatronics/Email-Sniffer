import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { resolve } from "node:path";
import { PlaywrightWebsiteFetcher, TesseractOCRClient } from "../../src";
import { loadEnv } from "../../src/config";
import {
	createEmailGenerator,
	GoldenEntry,
	goldenDataSet,
	hydrateCheckpointMap,
	log,
	saveCheckpoint,
} from "../setup";

const logPath = resolve(__dirname, "benchmark.log");
const checkpointPath = resolve(__dirname, "checkpoint.jsonl");
const numPagesValues = [1, 2, 3];

describe("numPagesSerp benchmark", () => {
	const matchedByNumPages = new Map<number, number>();
	const checkpointMap: Record<string, boolean> = {};
	let fetcher: PlaywrightWebsiteFetcher | undefined;
	let ocrClient: TesseractOCRClient | undefined;

	const recordMatch = (numPages: number, matched: boolean) => {
		if (matched)
			matchedByNumPages.set(
				numPages,
				(matchedByNumPages.get(numPages) ?? 0) + 1,
			);
	};

	beforeAll(async () => {
		try {
			hydrateCheckpointMap(checkpointMap, checkpointPath);
			fetcher = await PlaywrightWebsiteFetcher.createFetcher({});
			ocrClient = await TesseractOCRClient.create({
				workerCap: 2,
				cachePath: loadEnv().tesseractCachePath,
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

	describe.each(numPagesValues)("with %d SERP pages", (numPages) => {
		test.each([...goldenDataSet.entries()])(
			"runs EmailGenerator for %s",
			async (companyUrl: string, entry: GoldenEntry) => {
				if (!fetcher || !ocrClient)
					throw new Error("Benchmark dependencies were not initialized");

				const benchmarkParam = String(numPages);
				const checkpointKey = `${benchmarkParam}-${companyUrl}`;
				if (checkpointKey in checkpointMap) {
					recordMatch(numPages, checkpointMap[checkpointKey]);
					return;
				}

				log(`Case Start: [numPages=${numPages}] [${companyUrl}]`, logPath);
				const startTime = Date.now();
				const generator = createEmailGenerator(fetcher, ocrClient, {
					webSearcherConfig: { numPagesToSearch: numPages },
				});
				const result = await generator.inferEmail({
					firstName: entry.firstName,
					lastName: entry.lastName,
					companyUrl,
				});

				const matched =
					result.success &&
					entry.goldenResults.some(
						(email) => email.toLowerCase() === result.inferredEmail,
					);
				recordMatch(numPages, matched);

				log(
					[
						`Case Result: [numPages=${numPages}] [${companyUrl}]`,
						`  Result: ${matched ? "MATCH" : "MISS"}`,
						`  Expected: ${entry.goldenResults.join(", ")}`,
						`  Received: ${result.success ? result.inferredEmail : "N/A"}`,
						`  Reason: ${result.success ? "N/A" : result.reason}`,
						`  Duration: ${Date.now() - startTime}ms`,
						"",
					].join("\n"),
					logPath,
				);
				saveCheckpoint(benchmarkParam, companyUrl, matched, checkpointPath);
				checkpointMap[checkpointKey] = matched;

				expect(result).toBeDefined();
			},
			100_000,
		);

		afterAll(() => {
			log(
				`##### SERP Result: [numPages=${numPages}]: ${matchedByNumPages.get(numPages) ?? 0}/${goldenDataSet.size} golden tests matched #####`,
				logPath,
			);
		});
	});

	afterAll(async () => {
		if (!fetcher) return;

		try {
			const rankedPageCounts = numPagesValues
				.map((numPages) => ({
					numPages,
					matched: matchedByNumPages.get(numPages) ?? 0,
				}))
				.sort((a, b) => b.matched - a.matched);

			rankedPageCounts.forEach(({ numPages, matched }, index) => {
				const message = `${index + 1}. numPagesSerp benchmark [numPages=${numPages}]: ${matched}/${goldenDataSet.size} golden tests matched`;
				log(message, logPath);
				console.info(message);
			});
		} finally {
			await fetcher.close();
			if (ocrClient) await ocrClient.shutdownScheduler();
		}
	});
});
