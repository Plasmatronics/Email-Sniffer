import axios, { type AxiosResponse } from "axios";
import { getJson } from "serpapi";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { SerpClient } from "./SerpClient";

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

describe("SerpClient", () => {
	const search = vi.mocked(getJson);
	const head = vi.spyOn(axios, "head");

	beforeEach(() => {
		search.mockReset();
		search.mockResolvedValue(apiResponse);
		head.mockReset();
		head.mockResolvedValue({ status: 204 } as AxiosResponse);
	});

	test("sends one request for the first page by default", async () => {
		const client = new SerpClient("test-api-key");

		await client.search("OpenAI", { numPages: 1 });

		expect(search).toHaveBeenCalledOnce();
		expect(search).toHaveBeenCalledWith({
			engine: "google",
			api_key: "test-api-key",
			q: "OpenAI",
			location: "United States",
			start: 0,
		});
	});

	test("requests each configured page using the next result offset", async () => {
		const client = new SerpClient("test-api-key");

		await client.search("OpenAI", { numPages: 3 });

		expect(search).toHaveBeenCalledTimes(3);
		expect(search.mock.calls.map(([params]) => params)).toEqual([
			{
				engine: "google",
				api_key: "test-api-key",
				q: "OpenAI",
				location: "United States",
				start: 0,
			},
			{
				engine: "google",
				api_key: "test-api-key",
				q: "OpenAI",
				location: "United States",
				start: 10,
			},
			{
				engine: "google",
				api_key: "test-api-key",
				q: "OpenAI",
				location: "United States",
				start: 20,
			},
		]);
	});

	test("flattens successful page results in page order", async () => {
		search
			.mockResolvedValueOnce({
				organic_results: [apiResponse.organic_results[0]],
			})
			.mockResolvedValueOnce({
				organic_results: [
					{
						...apiResponse.organic_results[0],
						position: 2,
						title: "Second result",
					},
				],
			});
		const client = new SerpClient("test-api-key");

		await expect(client.search("Wonder", { numPages: 2 })).resolves.toEqual([
			apiResponse.organic_results[0],
			{
				...apiResponse.organic_results[0],
				position: 2,
				title: "Second result",
			},
		]);
	});

	test("returns successful page results when another page fails", async () => {
		search
			.mockRejectedValueOnce(new Error("page request failed"))
			.mockResolvedValueOnce(apiResponse);
		const client = new SerpClient("test-api-key");

		await expect(client.search("Wonder", { numPages: 2 })).resolves.toEqual(
			apiResponse.organic_results,
		);
	});

	test("returns no results when every page fails", async () => {
		search.mockRejectedValue(new Error("request failed"));
		const client = new SerpClient("test-api-key");

		await expect(client.search("Wonder", { numPages: 2 })).resolves.toEqual([]);
	});

	test("returns no results when the response is malformed", async () => {
		search.mockResolvedValue({
			organic_results: [{ link: "https://wonder.com/", position: 1 }],
		});
		const client = new SerpClient("test-api-key");

		await expect(client.search("Wonder", { numPages: 1 })).resolves.toEqual([]);
	});

	test.each([
		[0, 1],
		[-1, 1],
		[6, 5],
		[100, 5],
	])("clamps %s requested pages to %s pages", async (requested, expected) => {
		const client = new SerpClient("test-api-key");

		await client.search("OpenAI", { numPages: requested });

		expect(search).toHaveBeenCalledTimes(expected);
	});

	test("reports a healthy connectivity check", async () => {
		const client = new SerpClient("test-api-key");

		await expect(client.healthCheck()).resolves.toMatchObject({
			isHealthy: true,
			service: "SerpClient",
		});
		expect(head).toHaveBeenCalledWith(
			"https://connectivitycheck.gstatic.com/generate_204",
			expect.objectContaining({ signal: expect.any(AbortSignal) }),
		);
	});

	test("reports an unhealthy connectivity check when the request fails", async () => {
		head.mockRejectedValue(new Error("request failed"));
		const client = new SerpClient("test-api-key");

		await expect(client.healthCheck()).resolves.toMatchObject({
			isHealthy: false,
			service: "SerpClient",
			message:
				"An error occurred while health testing SerpClient: request failed",
		});
	});

	test("reports an unhealthy connectivity check for an unexpected status", async () => {
		head.mockResolvedValue({ status: 200 } as AxiosResponse);
		const client = new SerpClient("test-api-key");

		await expect(client.healthCheck()).resolves.toMatchObject({
			isHealthy: false,
			message:
				"An error occurred while health testing SerpClient: Unexpected connectivity response: 200",
		});
	});
});
