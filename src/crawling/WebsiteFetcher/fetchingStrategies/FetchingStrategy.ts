import { APIResponse, Response as PlaywrightResponse } from "playwright";
import { FetchResult, WebsiteFetcherConfig } from "../websiteFetcher.types";
import { ResponseDocumentType } from "../../../utils";

export type FetchResponse = APIResponse<unknown> | PlaywrightResponse;

export class HttpResponseError extends Error {
	constructor(
		readonly status: number | undefined,
		url: string,
	) {
		super(`HTTP ${status ?? "undefined"} for ${url}`);
	}

	get isClientError(): boolean {
		return !!this.status && this.status >= 400 && this.status < 500;
	}
}

export interface NormalizedResponse {
	body: Buffer;
	contentType: string;
	documentType: Exclude<ResponseDocumentType, "unknown">;
}

export abstract class FetchStrategy<T extends FetchResponse> {
	abstract isPreferredStrategy(url: string): boolean;

	abstract fetch(
		url: string,
		config: WebsiteFetcherConfig,
	): Promise<FetchResult | undefined>;

	protected abstract normalizeResponse(
		response: T,
	): Promise<NormalizedResponse | undefined>;
}
