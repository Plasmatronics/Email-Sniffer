import { APIResponse, Response as PlaywrightResponse } from "playwright";
import { FetchResult, WebsiteFetcherConfig } from "../websiteFetcher.types";
import { ResponseDocumentType } from "../../../utils";

export type FetchResponse = APIResponse<any> | PlaywrightResponse;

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
