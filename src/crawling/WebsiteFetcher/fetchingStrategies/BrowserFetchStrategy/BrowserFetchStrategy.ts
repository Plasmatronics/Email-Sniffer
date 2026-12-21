import { Browser, Page, Response } from "playwright";
import { FetchResult, WebsiteFetcherConfig } from "../../websiteFetcher.types";
import {
	FetchStrategy,
	HttpResponseError,
	NormalizedResponse,
} from "../FetchingStrategy";
import { getResponseDocumentType } from "../../../../utils";

export class BrowserFetchStrategy extends FetchStrategy<Response> {
	constructor(private readonly browser: Browser) {
		super();
	}

	isPreferredStrategy(url: string): boolean {
		return !/\.pdf(?:[?#]|$)/i.test(url);
	}

	async fetch(
		url: string,
		config: WebsiteFetcherConfig,
	): Promise<FetchResult | undefined> {
		let page: Page | undefined = undefined;

		try {
			page = await this.browser.newPage();
			const response = await page.goto(url, {
				waitUntil: "domcontentloaded",
				timeout: config.timeout,
			});

			if (!response || !response.ok()) {
				throw new HttpResponseError(response?.status(), url);
			}

			const normalizedResponse = await this.normalizeResponse(response);
			if (!normalizedResponse) return undefined;

			const {
				body: responseBody,
				contentType,
				documentType,
			} = normalizedResponse;
			const buffer =
				documentType === "pdf"
					? responseBody
					: await this.getRenderedHtml(page);

			if (buffer.byteLength > config.maxContentLength) {
				throw new Error("Content exceeds maximum length");
			}

			return {
				data: buffer,
				contentType:
					documentType === "pdf"
						? "application/pdf"
						: (contentType ?? "text/html"),
			};
		} finally {
			if (page) await page.close();
		}
	}

	private async getRenderedHtml(page: Page): Promise<Buffer> {
		await this.waitForLinkIdle(page, 750, 3000);
		return Buffer.from(await page.content(), "utf-8");
	}

	private async waitForLinkIdle(
		page: Page,
		idleMs: number,
		maxWaitMs: number,
	): Promise<void> {
		await page.evaluate(
			({ idleMs, maxWaitMs }) => {
				return new Promise<void>((resolve) => {
					let idleTimer: ReturnType<typeof globalThis.setTimeout>;

					const resetIdleTimer = () => {
						globalThis.clearTimeout(idleTimer);
						idleTimer = globalThis.setTimeout(finish, idleMs);
					};

					const containsLink = (node: unknown): boolean => {
						return (
							node instanceof globalThis.Element &&
							(node.matches("a[href]") ||
								node.querySelector("a[href]") !== null)
						);
					};

					const observer = new globalThis.MutationObserver((mutations) => {
						const linksChanged = mutations.some((mutation) => {
							if (mutation.type === "attributes")
								return mutation.target instanceof globalThis.HTMLAnchorElement;

							return (
								Array.from(mutation.addedNodes).some(containsLink) ||
								Array.from(mutation.removedNodes).some(containsLink)
							);
						});

						if (linksChanged) resetIdleTimer();
					});

					observer.observe(globalThis.document.documentElement, {
						childList: true,
						subtree: true,
						attributes: true,
						attributeFilter: ["href"],
					});

					const finish = () => {
						observer.disconnect();
						globalThis.clearTimeout(idleTimer);
						globalThis.clearTimeout(maxTimer);
						resolve();
					};

					const maxTimer = globalThis.setTimeout(finish, maxWaitMs);
					resetIdleTimer();
				});
			},
			{ idleMs, maxWaitMs },
		);
	}

	protected async normalizeResponse(
		response: Response,
	): Promise<NormalizedResponse | undefined> {
		const body = Buffer.from(await response.body());
		const contentType = await response.headerValue("content-type");

		const documentType = getResponseDocumentType(contentType, body);
		if (documentType === "unknown") return undefined;
		if (
			documentType === "html" &&
			contentType?.split(";", 1)[0].trim().toLowerCase() === "application/pdf"
		)
			throw new Error("Expected a PDF response but received HTML");

		const normalizedContentType = contentType ?? "text/html";

		return {
			body,
			contentType:
				documentType === "pdf" ? "application/pdf" : normalizedContentType,
			documentType,
		};
	}
}
