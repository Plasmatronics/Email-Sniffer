import axios, { type AxiosResponse } from "axios";
import { getJson } from "serpapi";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { SerperClient } from "./SerperClient";

vi.mock("serpapi", () => ({
	getJson: vi.fn(),
}));

const apiResponse = {
	organic_results: [
		{
			position: 1,
			title: "Wonder",
			link: "https://wonder.com/",
			snippet: "Wonder's official website.",
		},
	],
};

describe("SerperClient", () => {
	const search = vi.mocked(getJson);
	const head = vi.spyOn(axios, "head");

	beforeEach(() => {
		search.mockReset();
		search.mockResolvedValue(apiResponse);
		head.mockReset();
		head.mockResolvedValue({ status: 204 } as AxiosResponse);
	});

	test("sends the query and API key to SerpApi", async () => {
		const client = new SerperClient("test-api-key");

		await client.search("OpenAI");

		expect(search).toHaveBeenCalledWith({
			engine: "google",
			api_key: "test-api-key",
			q: "OpenAI",
			location: "United States",
		});
	});

	test("returns validated organic search results", async () => {
		const client = new SerperClient("test-api-key");

		await expect(client.search("Wonder")).resolves.toEqual(
			apiResponse.organic_results,
		);
	});

	test("rejects a malformed API response", async () => {
		search.mockResolvedValue({
			organic_results: [{ link: "https://wonder.com/", position: 1 }],
		});
		const client = new SerperClient("test-api-key");

		await expect(client.search("Wonder")).rejects.toThrow(
			"An error has occurred during web search",
		);
	});

	test("reports HTTP failures", async () => {
		search.mockRejectedValue(new Error("request failed"));
		const client = new SerperClient("test-api-key");

		await expect(client.search("Wonder")).rejects.toThrow(
			"An error has occurred during web search: request failed",
		);
	});

	test("reports a healthy connectivity check", async () => {
		const client = new SerperClient("test-api-key");

		await expect(client.healthCheck()).resolves.toMatchObject({
			isHealthy: true,
			service: "SerperClient",
		});
		expect(head).toHaveBeenCalledWith(
			"https://connectivitycheck.gstatic.com/generate_204",
			expect.objectContaining({ signal: expect.any(AbortSignal) }),
		);
	});

	test("reports an unhealthy connectivity check when the request fails", async () => {
		head.mockRejectedValue(new Error("request failed"));
		const client = new SerperClient("test-api-key");

		await expect(client.healthCheck()).resolves.toMatchObject({
			isHealthy: false,
			service: "SerperClient",
			message:
				"An error occurred while health testing SerperClient: request failed",
		});
	});

	test("reports an unhealthy connectivity check for an unexpected status", async () => {
		head.mockResolvedValue({ status: 200 });
		const client = new SerperClient("test-api-key");

		await expect(client.healthCheck()).resolves.toMatchObject({
			isHealthy: false,
			message:
				"An error occurred while health testing SerperClient: Unexpected connectivity response: 200",
		});
	});
});
