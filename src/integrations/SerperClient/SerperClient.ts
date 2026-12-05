import axios from "axios";
import { SerperResponseSchema } from "./serperSchemas";
import { HealthCheck, SnifferIntegration, WebSearchResult } from "../../types";
import { logger } from "../../infrastructure";
import { getJson } from "serpapi";

export interface WebSearchClient {
	search(query: string): Promise<WebSearchResult[]>;
}

export class SerperClient implements WebSearchClient, SnifferIntegration {
	private readonly serviceName = "SerperClient";

	constructor(private readonly apiKey: string) {}

	async search(query: string): Promise<WebSearchResult[]> {
		try {
			const startTime = Date.now();
			const childLogger = logger.child({
				serviceName: this.serviceName,
				query,
			});
			childLogger.info("Initializing Serping");
			const response = await getJson({
				engine: "google",
				api_key: this.apiKey,
				q: query,
				location: "United States",
			});

			const organicResults = SerperResponseSchema.parse(
				response.organic_results,
			);

			childLogger.info(
				{ results: organicResults.length, durationMs: Date.now() - startTime },
				"Serp completed",
			);
			return organicResults;
		} catch (err: unknown) {
			if (axios.isAxiosError(err)) {
				const details = err.response?.data
					? JSON.stringify(err.response.data)
					: err.message;

				throw new Error(
					`An error has occurred during web search: Serper search failed with status ${err.response?.status ?? "N/A"}: ${details}`,
					{ cause: err },
				);
			}

			throw new Error(
				`An error has occurred during web search: ${err instanceof Error ? err.message : "An unknown error has occurred"}`,
				{ cause: err },
			);
		}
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
