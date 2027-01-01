import { describe, test } from "vitest";
import { PlaywrightWebsiteFetcher } from "./PlaywrightWebsiteFetcher";
import { logger } from "../../../infrastructure";
import { websiteFetcherConfig } from "../../../config";

const url = process.env.SMOKE_TEST_URL ?? "";
if (!url) logger.warn("Tests skipped because SMOKE_TEST_URL is not provided.");

describe.skipIf(!url)("PlaywrightWebsiteFetcher smoke tests", () => {
	test("fetches a live website and reports HTTP errors", async () => {
		const fetcher = await PlaywrightWebsiteFetcher.createFetcher({});

		try {
			try {
				const result = await fetcher.fetch(url, {
					...websiteFetcherConfig,
					timeout: 15000,
				});

				console.log("Successfully fetched:", url);
				console.log("Content type:", result.contentType);
				console.log("Bytes received:", result.data.byteLength);
			} catch (error) {
				console.error("Live fetch failed:", error);
				throw error;
			}
		} finally {
			await fetcher.close();
		}
	}, 30000);
});
