import { describe, expect, test } from "vitest";
import { SerpClient } from "../../integrations";
import { WebSearcher } from "./WebSearcher";
import { webSearcherQueryAddons } from "../../config";

const apiKey = process.env.SERP_API_KEY;

describe("WebSearcher integration", () => {
	test("returns live results from its search strategies", async () => {
		if (!apiKey) throw new Error("SERP_API_KEY is required");
		const searcher = new WebSearcher(new SerpClient(apiKey), {
			queryAddons: webSearcherQueryAddons,
		});

		const results = await searcher.fetchResults("Obama Foundation", 1);

		expect(results.length).toBeGreaterThan(0);
	});
});
