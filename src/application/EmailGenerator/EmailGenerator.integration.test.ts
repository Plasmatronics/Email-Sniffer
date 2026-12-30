import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { TesseractOCRClient } from "../../integrations";
import { PlaywrightWebsiteFetcher } from "../../crawling/WebsiteFetcher/PlaywrightWebsiteFetcher";
import { EmailGeneratorFactory } from "../EmailGeneratorFactory";

const fromMailbox = process.env.FROM_MAILBOX;
const ehloHostName = process.env.SMTP_EHLO_HOSTNAME;
const apiKey = process.env.SERP_API_KEY;
const smokeTestUrl = process.env.SMOKE_TEST_URL;
const smokeTestFirstName = process.env.SMOKE_TEST_FIRST_NAME;
const smokeTestLastName = process.env.SMOKE_TEST_LAST_NAME;
const tesseractCachePath = process.env.TESSERACT_CACHE_PATH;
const smokeTestEnabled = Boolean(
	fromMailbox &&
	ehloHostName &&
	apiKey &&
	smokeTestUrl &&
	smokeTestFirstName &&
	smokeTestLastName &&
	tesseractCachePath,
);

describe.skipIf(!smokeTestEnabled)("EmailGenerator smoke test", () => {
	let websiteFetcher: PlaywrightWebsiteFetcher;
	let ocrClient: TesseractOCRClient;

	beforeAll(async () => {
		websiteFetcher = await PlaywrightWebsiteFetcher.createFetcher({});
		ocrClient = await TesseractOCRClient.create({
			workerCap: 2,
			cachePath: tesseractCachePath!,
		});
	});

	afterAll(async () => {
		if (websiteFetcher) await websiteFetcher.close();
		if (ocrClient) await ocrClient.shutdownScheduler();
	});

	test("EmailGenerator Integration Test", async () => {
		const generator = new EmailGeneratorFactory(
			fromMailbox!,
			ehloHostName!,
			apiKey!,
		).createEmailGenerator(websiteFetcher, ocrClient, {});

		const result = await generator.inferEmail({
			firstName: smokeTestFirstName!,
			lastName: smokeTestLastName!,
			companyUrl: smokeTestUrl!,
		});

		expect(result.success).toBe(true);
	}, 250_000);
});
