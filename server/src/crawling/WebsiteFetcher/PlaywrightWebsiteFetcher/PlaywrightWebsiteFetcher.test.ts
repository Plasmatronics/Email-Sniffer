import { chromium } from "playwright-extra";
import type { Browser, BrowserContext, Page, Response } from "playwright";
import { describe, expect, test, vi } from "vitest";
import { PlaywrightWebsiteFetcher } from "./PlaywrightWebsiteFetcher";
import type {
	FetchResponse,
	FetchStrategy,
} from "../fetchingStrategies/FetchingStrategy";

const launch = vi.spyOn(chromium, "launch");
vi.spyOn(chromium, "use").mockReturnValue(chromium);

const config = {
	maxContentLength: 1_000,
	timeout: 5_000,
};

async function createFetcher(
	overrides: {
		content?: string;
		response?: Partial<Response> | null;
		fetchingStrategies?: FetchStrategy<FetchResponse>[];
	} = {},
) {
	const page = {
		isClosed: vi.fn().mockReturnValue(false),
		goto: vi.fn().mockResolvedValue(
			overrides.response !== undefined
				? overrides.response
				: {
						ok: () => true,
						status: () => 200,
						headerValue: vi.fn().mockResolvedValue("text/html; charset=utf-8"),
						body: vi.fn().mockResolvedValue(Buffer.from("http response")),
					},
		),
		content: vi
			.fn()
			.mockResolvedValue(overrides.content ?? "<body>content</body>"),
		evaluate: vi.fn().mockResolvedValue(undefined),
		close: vi.fn().mockResolvedValue(undefined),
	} as unknown as Page;
	const requestGet = vi.fn().mockResolvedValue(
		overrides.response !== undefined
			? overrides.response
			: {
					ok: () => true,
					status: () => 200,
					headers: () => ({
						"content-type": "text/html; charset=utf-8",
					}),
					body: vi.fn().mockResolvedValue(Buffer.from("http content")),
				},
	);
	const context = {
		newPage: vi.fn().mockResolvedValue(page),
		request: {
			get: requestGet,
		},
		close: vi.fn().mockResolvedValue(undefined),
	} as unknown as BrowserContext;
	const browser = {
		newContext: vi.fn().mockResolvedValue(context),
		close: vi.fn().mockResolvedValue(undefined),
	} as unknown as Browser;

	launch.mockResolvedValue(browser);

	return {
		fetcher: await PlaywrightWebsiteFetcher.createFetcher(
			{},
			overrides.fetchingStrategies,
		),
		browser,
		context,
		page,
		requestGet,
	};
}

describe("PlaywrightWebsiteFetcher", () => {
	test("fetches page content and response content type", async () => {
		const { fetcher, context, page, requestGet } = await createFetcher();

		await expect(fetcher.fetch("https://example.com", config)).resolves.toEqual(
			{
				data: Buffer.from("<body>content</body>"),
				contentType: "text/html; charset=utf-8",
			},
		);
		expect(context.newPage).toHaveBeenCalledOnce();
		expect(requestGet).not.toHaveBeenCalled();
		expect(launch).toHaveBeenCalled();
		expect(page.goto).toHaveBeenCalledWith("https://example.com", {
			waitUntil: "domcontentloaded",
			timeout: 5_000,
		});
	});

	test("fetches raw response bytes for non-HTML content", async () => {
		const pdf = Buffer.from("%PDF-1.7");
		const { fetcher, context, page, requestGet } = await createFetcher({
			response: {
				ok: () => true,
				status: () => 200,
				headers: () => ({ "content-type": "application/pdf" }),
				body: vi.fn().mockResolvedValue(pdf),
			},
		});

		await expect(
			fetcher.fetch("https://example.com/report.pdf", config),
		).resolves.toEqual({
			data: pdf,
			contentType: "application/pdf",
		});
		expect(page.content).not.toHaveBeenCalled();
		expect(context.newPage).not.toHaveBeenCalled();
		expect(requestGet).toHaveBeenCalledOnce();
	});

	test("tries the next strategy when the preferred strategy rejects its response", async () => {
		const preferredStrategy = {
			isPreferredStrategy: vi.fn().mockReturnValue(true),
			fetch: vi
				.fn()
				.mockRejectedValue(
					new Error("Expected a PDF response but received HTML"),
				),
		} as unknown as FetchStrategy<FetchResponse>;
		const fallbackResult = {
			data: Buffer.from("fallback"),
			contentType: "text/plain",
		};
		const fallbackStrategy = {
			isPreferredStrategy: vi.fn().mockReturnValue(false),
			fetch: vi.fn().mockResolvedValue(fallbackResult),
		} as unknown as FetchStrategy<FetchResponse>;
		const { fetcher } = await createFetcher({
			fetchingStrategies: [fallbackStrategy, preferredStrategy],
		});

		await expect(
			fetcher.fetch("https://example.com/page", config),
		).resolves.toEqual(fallbackResult);
		expect(preferredStrategy.fetch).toHaveBeenCalledOnce();
		expect(fallbackStrategy.fetch).toHaveBeenCalledOnce();
	});

	test("closes the page after a successful fetch", async () => {
		const { fetcher, page } = await createFetcher();

		await fetcher.fetch("https://example.com", config);

		expect(page.close).toHaveBeenCalledOnce();
	});

	test("closes the page when navigation fails", async () => {
		const { fetcher, page } = await createFetcher();
		vi.mocked(page.goto).mockRejectedValueOnce(new Error("navigation failed"));

		await expect(fetcher.fetch("https://example.com", config)).rejects.toThrow(
			"navigation failed",
		);
		expect(page.close).toHaveBeenCalledOnce();
	});

	test("rejects an unsuccessful HTTP response", async () => {
		const { fetcher, page, requestGet } = await createFetcher({
			response: {
				ok: () => false,
				status: () => 404,
			},
		});

		await expect(
			fetcher.fetch("https://example.com/missing", config),
		).rejects.toThrow("HTTP 404 for https://example.com/missing");
		expect(page.close).toHaveBeenCalledOnce();
		expect(requestGet).not.toHaveBeenCalled();
	});

	test("rejects when Playwright returns no response", async () => {
		const { fetcher } = await createFetcher({ response: null });

		await expect(fetcher.fetch("https://example.com", config)).rejects.toThrow(
			"HTTP undefined for https://example.com",
		);
	});

	test("rejects content larger than the configured maximum", async () => {
		const { fetcher, page } = await createFetcher({ content: "123456" });

		await expect(
			fetcher.fetch("https://example.com", { ...config, maxContentLength: 5 }),
		).rejects.toThrow("Content exceeds maximum length");
		expect(page.close).toHaveBeenCalledOnce();
	});

	test("closes the context and browser", async () => {
		const { fetcher, context, browser } = await createFetcher();

		await fetcher.close();

		expect(context.close).toHaveBeenCalledOnce();
		expect(browser.close).toHaveBeenCalledOnce();
	});

	test("closes the browser when closing the context fails", async () => {
		const { fetcher, context, browser } = await createFetcher();
		vi.mocked(context.close).mockRejectedValueOnce(
			new Error("context close failed"),
		);
		vi.mocked(browser.close).mockRejectedValueOnce(
			new Error("browser close failed"),
		);

		await expect(fetcher.close()).resolves.toBeUndefined();

		expect(context.close).toHaveBeenCalledOnce();
		expect(browser.close).toHaveBeenCalledOnce();
	});
});
