import type { BrowserContext, Page } from "playwright";
import { describe, expect, test, vi } from "vitest";
import { BrowserFetchStrategy } from "./BrowserFetchStrategy";

const config = { maxContentLength: 1_000, timeout: 5_000 };

function createPage(response: unknown) {
	return {
		isClosed: vi.fn().mockReturnValue(false),
		goto: vi.fn().mockResolvedValue(response),
		evaluate: vi.fn().mockResolvedValue(undefined),
		content: vi.fn().mockResolvedValue("<body>rendered</body>"),
		close: vi.fn().mockResolvedValue(undefined),
	} as unknown as Page;
}

function createStrategy(page: Page) {
	const context = {
		newPage: vi.fn().mockResolvedValue(page),
	} as unknown as BrowserContext;

	return { context, strategy: new BrowserFetchStrategy(context) };
}

describe("BrowserFetchStrategy", () => {
	test("supports non-PDF URLs", () => {
		const strategy = new BrowserFetchStrategy({} as BrowserContext);

		expect(strategy.isPreferredStrategy("https://example.com/page")).toBe(true);
		expect(strategy.isPreferredStrategy("https://example.com/report.pdf")).toBe(
			false,
		);
	});

	test("fetches rendered HTML through a browser context page", async () => {
		const page = createPage({
			ok: () => true,
			status: () => 200,
			headerValue: vi.fn().mockResolvedValue("text/html; charset=utf-8"),
			body: vi.fn().mockResolvedValue(Buffer.from("http response")),
		});
		const { context, strategy } = createStrategy(page);

		await expect(
			strategy.fetch("https://example.com/page", config),
		).resolves.toEqual({
			data: Buffer.from("<body>rendered</body>"),
			contentType: "text/html; charset=utf-8",
		});
		expect(context.newPage).toHaveBeenCalledOnce();
		expect(page.close).toHaveBeenCalledOnce();
	});

	test("returns raw PDF bytes when the response is mislabeled", async () => {
		const pdf = Buffer.from("%PDF-1.7");
		const page = createPage({
			ok: () => true,
			status: () => 200,
			headerValue: vi.fn().mockResolvedValue("application/json"),
			body: vi.fn().mockResolvedValue(pdf),
		});
		const { strategy } = createStrategy(page);

		await expect(
			strategy.fetch("https://example.com/download", config),
		).resolves.toEqual({ data: pdf, contentType: "application/pdf" });
		expect(page.evaluate).not.toHaveBeenCalled();
	});

	test("rejects HTML when a response claims to be a PDF", async () => {
		const page = createPage({
			ok: () => true,
			status: () => 200,
			headerValue: vi.fn().mockResolvedValue("application/pdf"),
			body: vi.fn().mockResolvedValue(Buffer.from("<!DOCTYPE html>")),
		});
		const { strategy } = createStrategy(page);

		await expect(
			strategy.fetch("https://example.com/download", config),
		).rejects.toThrow("Expected a PDF response but received HTML");
		expect(page.content).not.toHaveBeenCalled();
	});

	test("does not close a page that is already closed", async () => {
		const page = createPage({
			ok: () => true,
			status: () => 200,
			headerValue: vi.fn().mockResolvedValue("text/html"),
			body: vi.fn().mockResolvedValue(Buffer.from("response")),
		});
		vi.mocked(page.isClosed).mockReturnValue(true);
		const { strategy } = createStrategy(page);

		await strategy.fetch("https://example.com/page", config);

		expect(page.close).not.toHaveBeenCalled();
	});

	test("rejects when closing the page fails after a successful fetch", async () => {
		const page = createPage({
			ok: () => true,
			status: () => 200,
			headerValue: vi.fn().mockResolvedValue("text/html"),
			body: vi.fn().mockResolvedValue(Buffer.from("response")),
		});
		vi.mocked(page.close).mockRejectedValueOnce(new Error("close failed"));
		const { strategy } = createStrategy(page);

		await expect(
			strategy.fetch("https://example.com/page", config),
		).rejects.toThrow(
			"An error occurred whilst closing the page: close failed",
		);
	});

	test("aggregates fetch and page-close errors", async () => {
		const navigationError = new Error("navigation failed");
		const page = createPage(undefined);
		vi.mocked(page.goto).mockRejectedValueOnce(navigationError);
		vi.mocked(page.close).mockRejectedValueOnce(new Error("close failed"));
		const { strategy } = createStrategy(page);

		const error = await strategy
			.fetch("https://example.com/page", config)
			.catch((err: unknown) => err);

		expect(error).toBeInstanceOf(AggregateError);
		expect((error as AggregateError).errors).toEqual([
			navigationError,
			expect.objectContaining({
				message: "An error occurred whilst closing the page: close failed",
			}),
		]);
	});
});
