import { APIResponse, BrowserContext } from "playwright";
import { FetchResult, WebsiteFetcherConfig } from "../../websiteFetcher.types";
import {
	FetchStrategy,
	HttpResponseError,
	NormalizedResponse,
} from "../FetchingStrategy";
import { getResponseDocumentType } from "../../../../utils";

export class HTTPFetchStrategy extends FetchStrategy<APIResponse<unknown>> {
	constructor(private readonly context: BrowserContext) {
		super();
	}

	isPreferredStrategy(url: string): boolean {
		return /\.pdf(?:[?#]|$)/i.test(url);
	}

	async fetch(
		url: string,
		config: WebsiteFetcherConfig,
	): Promise<FetchResult | undefined> {
		const response = await this.context.request.get(url, {
			timeout: config.timeout,
		});

		if (!response || !response.ok()) {
			throw new HttpResponseError(response?.status(), url);
		}

		const normalizedResponse = await this.normalizeResponse(response);
		if (!normalizedResponse) return undefined;
		if (normalizedResponse.body.byteLength > config.maxContentLength) {
			throw new Error("Content exceeds maximum length");
		}

		return {
			data: normalizedResponse.body,
			contentType: normalizedResponse.contentType,
		};
	}

	protected async normalizeResponse(
		response: APIResponse<unknown>,
	): Promise<NormalizedResponse | undefined> {
		const body = Buffer.from(await response.body());
		const contentType = response.headers()["content-type"] ?? null;
		const documentType = getResponseDocumentType(contentType, body);
		if (documentType !== "pdf") return undefined;

		return { body, contentType: "application/pdf", documentType };
	}
}
