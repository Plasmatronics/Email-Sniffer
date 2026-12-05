import { describe, expect, test } from "vitest";
import { SerperClient } from "./SerperClient";

const apiKey = process.env.SERPER_API_KEY;

describe("SerperClient integration", () => {
	test("returns live organic search results", async () => {
		if (!apiKey) throw new Error("SERPER_API_KEY is required");
		const client = new SerperClient(apiKey);

		expect(
			(await client.search("@wonder.com filetype:pdf")).length,
		).toBeGreaterThan(0);
	});
}, 50000);
