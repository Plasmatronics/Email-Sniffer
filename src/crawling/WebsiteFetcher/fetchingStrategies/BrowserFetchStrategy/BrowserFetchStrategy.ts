import { Browser, Page } from "playwright";
import {
	FetchResult,
	FetchStrategy,
	WebsiteFetcherConfig,
} from "../../websiteFetcher.types";

export class BrowserFetchStrategy implements FetchStrategy {
	constructor(private readonly browser: Browser) {}

	supports(url: string): boolean {
		return !/\.pdf(?:[?#]|$)/i.test(url);
	}

	async fetch(url: string, config: WebsiteFetcherConfig): Promise<FetchResult> {
		const page = await this.browser.newPage();

		try {
			const response = await page.goto(url, {
				waitUntil: "domcontentloaded",
				timeout: config.timeout,
			});

			if (!response || !response.ok()) {
				throw new Error(`HTTP ${response?.status()} for ${url}`);
			}

			await this.waitForLinkIdle(page, 750, 3000);

			const contentType = await response.headerValue("content-type");
			const buffer = Buffer.from(await page.content(), "utf-8");

			if (buffer.byteLength > config.maxContentLength) {
				throw new Error("Content exceeds maximum length");
			}

			return {
				data: buffer,
				contentType,
			};
		} finally {
			await page.close();
		}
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
}
