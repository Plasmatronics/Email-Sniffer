import axios from "axios";
import { SerpResponseSchema } from "./serpSchemas";
import { HealthCheck, SnifferIntegration, WebSearchResult } from "../../types";
import { logger } from "../../infrastructure";
import { EngineParameters, getJson } from "serpapi";

const MAX_NUM_PAGES = 5;
const MIN_NUM_PAGES = 1;
const RESULTS_PER_PAGE = 10;

export interface WebSearchConfig {
	numPages: number;
}
export interface WebSearchClient {
	search(query: string, config: WebSearchConfig): Promise<WebSearchResult[]>;
}

export class SerpClient implements WebSearchClient, SnifferIntegration {
	private readonly serviceName = "SerpClient";
	constructor(private readonly apiKey: string) {}

	async search(
		query: string,
		config: WebSearchConfig,
	): Promise<WebSearchResult[]> {
		const startTime = Date.now();
		const childLogger = logger.child({
			serviceName: this.serviceName,
			query,
		});

		try {
			const normalizedNumPages = this.normalizeNumPages(config.numPages);

			const searchResultsPromises = Array.from(
				{ length: normalizedNumPages },
				(_, idx) => {
					return this.singlePageSearch({
						engine: "google",
						api_key: this.apiKey,
						q: query,
						location: "United States",
						start: idx * RESULTS_PER_PAGE,
					});
				},
			);
			const results = await Promise.allSettled(searchResultsPromises);
			const successfulResults: WebSearchResult[] = [];
			const failedReasons: Array<[PromiseRejectedResult["reason"], number]> =
				[];

			for (let idx = 0; idx < results.length; idx++) {
				const result = results[idx];
				if (result.status === "fulfilled") {
					successfulResults.push(...result.value);
					continue;
				}

				failedReasons.push([result.reason, idx]);
			}

			for (const [reason, resultOffset] of failedReasons) {
				childLogger.warn(
					reason,
					`Serp Error: ${reason instanceof Error ? reason.message : "An unknown error ocurred"} whilst retrieving results starting at offset ${resultOffset}`,
				);
			}

			if (!successfulResults.length)
				throw new Error("Unable to retrieve any results");

			childLogger.info(
				{ results, durationMs: Date.now() - startTime },
				"Serp completed",
			);
			return successfulResults;
		} catch (err: unknown) {
			childLogger.error(
				err,
				`An error has occurred during single page search: ${err instanceof Error ? err.message : "An unknown error has occurred"}`,
			);

			return [];
		}
	}

	private async singlePageSearch(
		engineParams: EngineParameters,
	): Promise<WebSearchResult[]> {
		try {
			const { engine, api_key, q, location, start, ...restParams } =
				engineParams;
			if (!api_key) throw new Error("Missing API key");
			if (!q) throw new Error("Missing query");

			const response = await getJson({
				...restParams,
				engine: engine ?? "google",
				api_key,
				q,
				location: location ?? "United States",
				start: start ?? 0,
			});

			return SerpResponseSchema.parse(response.organic_results);
		} catch (err: unknown) {
			throw new Error(
				`An error has occurred during single page search: ${err instanceof Error ? err.message : "An unknown error has occurred"}`,
				{ cause: err },
			);
		}
	}

	private normalizeNumPages(numPages: number): number {
		return Math.max(Math.min(numPages, MAX_NUM_PAGES), MIN_NUM_PAGES);
	}

	async healthCheck(): Promise<HealthCheck> {
		const startTime = Date.now();
		try {
			const response = await axios.head(
				"https://connectivitycheck.gstatic.com/generate_204",
				{
					signal: AbortSignal.timeout(3000),
				},
			);

			if (response.status !== 204)
				throw new Error(`Unexpected connectivity response: ${response.status}`);

			return {
				isHealthy: true,
				requestTime: Date.now() - startTime,
				service: this.serviceName,
			};
		} catch (err: unknown) {
			return {
				isHealthy: false,
				requestTime: Date.now() - startTime,
				service: this.serviceName,
				message: `An error occurred while health testing ${this.serviceName}: ${err instanceof Error ? err.message : "Unable to connect to the internet"}`,
			};
		}
	}
}
