import { afterAll, beforeAll, describe, test } from "vitest";
import { resolve } from "node:path";
import {
	EmailGeneratorFactory,
	PlaywrightWebsiteFetcher,
	TesseractOCRClient,
} from "../../src";
import { loadEnv } from "../../src/config";
import {
	goldenDataSet,
	GoldenEntry,
	hydrateCheckpointMap,
	log,
	saveCheckpoint,
} from "../setup";

const logPath = resolve(__dirname, "benchmark.log");
const checkpointPath = resolve(__dirname, "checkpoint.jsonl");

const formatPercentage = (numerator: number, denominator: number): string =>
	denominator === 0
		? "N/A"
		: `${((numerator / denominator) * 100).toFixed(2)}%`;

describe("service quality benchmark", () => {
	const checkpointMap: Record<string, boolean> = {};
	let requests = 0;
	let returnedResults = 0;
	let correctResults = 0;
	let fetcher: PlaywrightWebsiteFetcher | undefined;
	let ocrClient: TesseractOCRClient | undefined;

	const { tesseractCachePath, ehloHostName, fromEmail, apiKey } = loadEnv();

	beforeAll(async () => {
		hydrateCheckpointMap(checkpointMap, checkpointPath);
		fetcher = await PlaywrightWebsiteFetcher.createFetcher({});
		ocrClient = await TesseractOCRClient.create({
			workerCap: 2,
			cachePath: tesseractCachePath,
		});
		log(
			`--------------------${new Date().toISOString()}--------------------`,
			logPath,
		);
	});

	test.each([...goldenDataSet.entries()])(
		"runs EmailGenerator for %s",
		async (companyUrl: string, entry: GoldenEntry) => {
			if (!fetcher || !ocrClient)
				throw new Error("Benchmark dependencies were not initialized");

			const returnedKey = `returned-${companyUrl}`;
			const correctKey = `correct-${companyUrl}`;
			requests++;
			// Both values are required: a match alone cannot measure coverage.
			if (returnedKey in checkpointMap && correctKey in checkpointMap) {
				if (checkpointMap[returnedKey]) returnedResults++;
				if (checkpointMap[returnedKey] && checkpointMap[correctKey])
					correctResults++;
				return;
			}

			log(`Case Start: [${companyUrl}]`, logPath);
			const generator = new EmailGeneratorFactory(
				fromEmail,
				ehloHostName,
				apiKey,
			).createEmailGenerator(fetcher, ocrClient, {});
			const result = await generator.inferEmail({
				firstName: entry.firstName,
				lastName: entry.lastName,
				companyUrl,
			});

			const returned = result.success;
			const correct =
				result.success &&
				entry.goldenResults.some(
					(email) => email.toLowerCase() === result.inferredEmail.toLowerCase(),
				);

			if (returned) returnedResults++;
			if (correct) correctResults++;

			log(
				[
					`Case Result: [${companyUrl}]`,
					`  Result: ${returned ? (correct ? "CORRECT" : "INCORRECT") : "NO RESULT"}`,
					`  Expected: ${entry.goldenResults.join(", ")}`,
					`  Received: ${result.success ? result.inferredEmail : "N/A"}`,
					"",
				].join("\n"),
				logPath,
			);
			saveCheckpoint("returned", companyUrl, returned, checkpointPath);
			saveCheckpoint("correct", companyUrl, correct, checkpointPath);
			checkpointMap[returnedKey] = returned;
			checkpointMap[correctKey] = correct;
		},
		250_000,
	);

	afterAll(async () => {
		try {
			const summary = [
				"Service Quality Benchmark",
				`  Requests evaluated (including checkpoints): ${requests}/${goldenDataSet.size}`,
				`  Result coverage: ${formatPercentage(returnedResults, requests)} (${returnedResults}/${requests} requests returned a result)`,
				`  Result accuracy: ${formatPercentage(correctResults, returnedResults)} (${correctResults}/${returnedResults} returned results were correct)`,
			].join("\n");
			log(summary, logPath);
			console.info(summary);
		} finally {
			try {
				if (fetcher) await fetcher.close();
			} finally {
				if (ocrClient) await ocrClient.shutdownScheduler();
			}
		}
	});
});
