import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { resolve } from "node:path";
import { PlaywrightWebsiteFetcher, TesseractOCRClient } from "../../src";
import { loadEnv } from "../../src/config";
import { candidateQueryAddons } from "./candidateQueries";
import {
	createEmailGenerator,
	goldenDataSet,
	GoldenEntry,
	hydrateCheckpointMap,
	log,
	saveCheckpoint,
} from "../setup";

const logPath = resolve(__dirname, "benchmark.log");
const checkpointPath = resolve(__dirname, "checkpoint.jsonl");

describe("searchQuery benchmark", () => {
	const matchedByQuery = new Map<string, number>();
	const checkpointMap: Record<string, boolean> = {};
	let fetcher: PlaywrightWebsiteFetcher | undefined;
	let ocrClient: TesseractOCRClient | undefined;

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

	describe.each(candidateQueryAddons)("query %s", (queryAddon) => {
		test.each([...goldenDataSet.entries()])(
			"runs EmailGenerator for %s",
			async (companyUrl: string, entry: GoldenEntry) => {
				if (!fetcher || !ocrClient)
					throw new Error("Benchmark dependencies were not initialized");
				const key = `${queryAddon}-${companyUrl}`;
				if (key in checkpointMap) {
					if (checkpointMap[key]) {
						matchedByQuery.set(
							queryAddon,
							(matchedByQuery.get(queryAddon) ?? 0) + 1,
						);
					}

					return;
				}

				log(`Case Start: [${queryAddon}] [${companyUrl}]`, logPath);
				const generator = createEmailGenerator(fetcher, ocrClient, {
					webSearcherQueryAddons: [queryAddon],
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

				if (matched)
					matchedByQuery.set(
						queryAddon,
						(matchedByQuery.get(queryAddon) ?? 0) + 1,
					);

				log(
					[
						`Case Result: [${queryAddon}] [${companyUrl}]`,
						`  Result: ${matched ? "MATCH" : "MISS"}`,
						`  Expected: ${entry.goldenResults.join(", ")}`,
						`  Received: ${result.success ? result.inferredEmail : "N/A"}`,
						"",
					].join("\n"),
					logPath,
				);
				saveCheckpoint(queryAddon, companyUrl, matched, checkpointPath);
				checkpointMap[key] = matched;

				expect(result).toBeDefined();
			},
			50_000,
		);

		afterAll(() => {
			if (fetcher)
				log(
					`##### Query Result: [${queryAddon}]: ${matchedByQuery.get(queryAddon) ?? 0}/${goldenDataSet.size} #####`,
					logPath,
				);
		});
	});

	afterAll(async () => {
		if (fetcher) {
			try {
				const rankedQueries = candidateQueryAddons
					.map((queryAddon) => ({
						queryAddon,
						matched: matchedByQuery.get(queryAddon) ?? 0,
					}))
					.sort((a, b) => b.matched - a.matched);

				rankedQueries.forEach(({ queryAddon, matched }, index) => {
					const message = `${index + 1}. searchQuery benchmark [${queryAddon}]: ${matched}/${goldenDataSet.size} golden tests matched`;
					log(message, logPath);
					console.info(message);
				});
			} finally {
				await fetcher.close();
				if (ocrClient) await ocrClient.shutdownScheduler();
			}
		}
	});
});
