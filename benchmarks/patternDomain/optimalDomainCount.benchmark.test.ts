import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { resolve } from "node:path";
import { PlaywrightWebsiteFetcher } from "../../src";
import {
	createEmailGenerator,
	goldenDataSet,
	GoldenEntry,
	hydrateCheckpointMap,
	log,
	saveCheckpoint,
} from "../setup";
import { optimalDomainCountConfigs } from "./optimalDomainCount";
import { emailGeneratorConfig } from "../../src/config";

const logPath = resolve(__dirname, "benchmark.log");
const checkpointPath = resolve(__dirname, "checkpoint.jsonl");
const BENCHMARK_COOLDOWN_MS = 2_000;

const waitForBenchmarkCooldown = async (): Promise<void> => {
	await new Promise<void>((resolve) =>
		setTimeout(resolve, BENCHMARK_COOLDOWN_MS),
	);
};

describe("searchQuery benchmark", () => {
	const matchedByQuery = new Map<string, number>();
	const checkpointMap: Record<string, boolean> = {};
	let fetcher: PlaywrightWebsiteFetcher | undefined;
	let hasRunLiveCase = false;

	beforeAll(async () => {
		try {
			hydrateCheckpointMap(checkpointMap, checkpointPath);
			fetcher = await PlaywrightWebsiteFetcher.createFetcher({});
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

	describe.each(optimalDomainCountConfigs)(
		"query %s",
		({ numDomainsToVerify }) => {
			const mapKey = `${numDomainsToVerify}`;

			test.each([...goldenDataSet.entries()])(
				"runs EmailGenerator for %s",
				async (companyUrl: string, entry: GoldenEntry) => {
					if (!fetcher)
						throw new Error("Benchmark fetcher was not initialized");

					const checkpointKey = `${numDomainsToVerify}-${companyUrl}`;
					if (checkpointKey in checkpointMap) {
						if (checkpointMap[checkpointKey]) {
							matchedByQuery.set(mapKey, (matchedByQuery.get(mapKey) ?? 0) + 1);
						}

						return;
					}

					log(
						`Case Start: [Num_Domains: ${numDomainsToVerify}] [${companyUrl}]`,
						logPath,
					);
					const generator = createEmailGenerator(fetcher, {
						emailGeneratorConfig: {
							catchAllEmailLocalPart:
								emailGeneratorConfig.catchAllEmailLocalPart,
							numDomainsToVerify,
						},
					});
					if (hasRunLiveCase) await waitForBenchmarkCooldown();
					hasRunLiveCase = true;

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
						matchedByQuery.set(mapKey, (matchedByQuery.get(mapKey) ?? 0) + 1);

					log(
						[
							`Case Result: [Num_Domains: ${numDomainsToVerify}] [${companyUrl}]`,
							`  Result: ${matched ? "MATCH" : "MISS"}`,
							`  Expected: ${entry.goldenResults.join(", ")}`,
							`  Received: ${result.success ? result.inferredEmail : "N/A"}`,
							`  Catch All: ${result.success ? result.catchAll : "N/A"}`,
							"",
						].join("\n"),
						logPath,
					);
					saveCheckpoint(mapKey, companyUrl, matched, checkpointPath);
					checkpointMap[checkpointKey] = matched;

					expect(result).toBeDefined();
				},
				50_000,
			);

			afterAll(() => {
				if (fetcher)
					log(
						`##### Query Result: [Num_Domains: ${numDomainsToVerify}]: ${matchedByQuery.get(mapKey) ?? 0}/${goldenDataSet.size} #####`,
						logPath,
					);
			});
		},
	);

	afterAll(async () => {
		if (fetcher) {
			try {
				const rankedQueries = optimalDomainCountConfigs
					.map((config) => {
						const { numDomainsToVerify } = config;
						const mapKey = `${numDomainsToVerify}`;
						return {
							numDomainsToVerify,
							matched: matchedByQuery.get(mapKey) ?? 0,
						};
					})
					.sort((a, b) => b.matched - a.matched);

				rankedQueries.forEach(({ numDomainsToVerify, matched }, index) => {
					const message = `${index + 1}. benchmark [Num_Domains: ${numDomainsToVerify}]: ${matched}/${goldenDataSet.size} golden tests matched`;
					log(message, logPath);
					console.info(message);
				});
			} finally {
				await fetcher.close();
			}
		}
	});
});
