import { describe, expect, test } from "vitest";
import { SerpClient } from "./SerpClient";

const apiKey = process.env.SERP_API_KEY;

describe("SerpClient integration", () => {
	test("returns live organic search results", async () => {
		if (!apiKey) throw new Error("SERP_API_KEY is required");
		const client = new SerpClient(apiKey);

		expect(
			(await client.search("@wonder.com filetype:pdf", { numPages: 1 })).length,
		).toBeGreaterThan(0);
	});
}, 50000);
