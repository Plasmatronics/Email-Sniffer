import { WebsiteFetcherConfig } from "./websiteFetcher.types";

export * from "./PlaywrightWebsiteFetcher";
export * from "./websiteFetcher.types";
export * from "./fetchingStrategies";

export const MAX_CONTENT_LENGTH = 25_000_000;

export const DEFAULT_WEBSITE_FETCHER_CONFIG: WebsiteFetcherConfig = {
	maxContentLength: MAX_CONTENT_LENGTH,
	timeout: 8_000,
};
