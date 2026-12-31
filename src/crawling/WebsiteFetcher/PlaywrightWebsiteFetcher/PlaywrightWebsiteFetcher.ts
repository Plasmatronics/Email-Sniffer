import { chromium } from "playwright-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import {
	FetchResult,
	WebsiteFetcher,
	WebsiteFetcherConfig,
} from "../websiteFetcher.types";
import { Browser, BrowserContext, LaunchOptions } from "playwright";
import { logger } from "../../../infrastructure";
import { BrowserFetchStrategy, HTTPFetchStrategy } from "../fetchingStrategies";
import {
	FetchResponse,
	FetchStrategy,
	HttpResponseError,
} from "../fetchingStrategies/FetchingStrategy";

export class PlaywrightWebsiteFetcher implements WebsiteFetcher {
	private readonly serviceName = "PlaywrightWebsiteFetcher";

	private constructor(
		private readonly browser: Browser,
		private readonly context: BrowserContext,
		private readonly fetchingStrategies: FetchStrategy<FetchResponse>[],
	) {}

	static async createFetcher(
		options: LaunchOptions,
		fetchingStrategies?: FetchStrategy<FetchResponse>[],
	): Promise<PlaywrightWebsiteFetcher> {
		try {
			chromium.use(StealthPlugin());
			const browser = await chromium.launch({
				...options,
				headless: process.env.NODE_ENV === "production" ? true : false,
			});
			const context = await browser.newContext();

			return new PlaywrightWebsiteFetcher(
				browser,
				context,
				fetchingStrategies ?? [
					new HTTPFetchStrategy(context),
					new BrowserFetchStrategy(context),
				],
			);
		} catch (err: unknown) {
			throw new Error(
				`There was an error creating the fetcher: ${err instanceof Error ? err.message : "An unknown error has occurred."}`,
				{ cause: err },
			);
		}
	}

	async fetch(url: string, config: WebsiteFetcherConfig): Promise<FetchResult> {
		const start = Date.now();
		const childLogger = logger.child({ serviceName: this.serviceName, url });
		childLogger.debug("Fetching website");

		try {
			const fetchStrategies = this.prioritizeFetchStrategies(url);
			const errors: Error[] = [];

			let result: FetchResult | undefined;
			for (const strategy of fetchStrategies) {
				try {
					const response = await strategy.fetch(url, config);
					if (response) {
						result = response;
						break;
					}
				} catch (err: unknown) {
					errors.push(
						err instanceof Error
							? err
							: new Error("An unknown error has occurred."),
					);

					if (err instanceof HttpResponseError && err.isClientError) {
						break;
					}
				}
			}

			if (result) {
				if (errors.length) {
					childLogger.debug(
						{ errors },
						"Errors occurred during fetching with some fetch strategies",
					);
				}

				return result;
			}

			if (errors.length === 1) throw errors[0];
			if (errors.length > 1) {
				const details = errors.map((error) => error.message).join("; ");
				throw new AggregateError(
					errors,
					`All fetch strategies failed: ${details}`,
				);
			}

			throw new Error("No strategy was able to fetch contents");
		} catch (err: unknown) {
			childLogger.error(
				{ err, durationMs: Date.now() - start },
				"Website fetch failed",
			);
			throw err;
		}
	}

	private prioritizeFetchStrategies(
		url: string,
	): FetchStrategy<FetchResponse>[] {
		let supportable = false;
		const prioritizedStrategies = this.fetchingStrategies.toSorted((a, b) => {
			const aSupportable = a.isPreferredStrategy(url);
			const bSupportable = b.isPreferredStrategy(url);

			if (aSupportable || bSupportable) supportable = true;
			return Number(bSupportable) - Number(aSupportable);
		});

		if (!supportable) throw new Error(`No fetch strategy supports ${url}`);
		return prioritizedStrategies;
	}

	async close(): Promise<void> {
		const childLogger = logger.child({ serviceName: this.serviceName });
		try {
			await this.context.close();
		} catch (err: unknown) {
			childLogger.warn({ err }, "Failed to close browser context cleanly");
		}

		try {
			await this.browser.close();
		} catch (err: unknown) {
			childLogger.warn({ err }, "Failed to close browser cleanly");
		}
	}
}
