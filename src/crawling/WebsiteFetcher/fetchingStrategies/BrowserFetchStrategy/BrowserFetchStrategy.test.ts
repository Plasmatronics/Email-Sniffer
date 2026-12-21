import type { Browser, Page } from "playwright";
import { describe, expect, test, vi } from "vitest";
import { BrowserFetchStrategy } from "./BrowserFetchStrategy";

const config = { maxContentLength: 1_000, timeout: 5_000 };

describe("BrowserFetchStrategy", () => {
	test("supports non-PDF URLs", () => {
		const strategy = new BrowserFetchStrategy({} as Browser);

		expect(strategy.isPreferredStrategy("https://example.com/page")).toBe(true);
		expect(strategy.isPreferredStrategy("https://example.com/report.pdf")).toBe(
			false,
		);
	});

	test("fetches rendered HTML through a browser page", async () => {
		const page = {
			goto: vi.fn().mockResolvedValue({
				ok: () => true,
				status: () => 200,
				headerValue: vi.fn().mockResolvedValue("text/html; charset=utf-8"),
				body: vi.fn().mockResolvedValue(Buffer.from("http response")),
			}),
			waitForLoadState: vi.fn().mockResolvedValue(undefined),
			locator: vi.fn().mockReturnValue({ count: vi.fn().mockResolvedValue(1) }),
			waitForTimeout: vi.fn().mockResolvedValue(undefined),
			evaluate: vi.fn().mockResolvedValue(undefined),
			content: vi.fn().mockResolvedValue("<body>rendered</body>"),
			close: vi.fn().mockResolvedValue(undefined),
		} as unknown as Page;
		const browser = {
			newPage: vi.fn().mockResolvedValue(page),
		} as unknown as Browser;
		const strategy = new BrowserFetchStrategy(browser);

		await expect(
			strategy.fetch("https://example.com/page", config),
		).resolves.toEqual({
			data: Buffer.from("<body>rendered</body>"),
			contentType: "text/html; charset=utf-8",
		});
		expect(page.close).toHaveBeenCalledOnce();
	});

	test("returns raw PDF bytes when the response is mislabeled", async () => {
		const pdf = Buffer.from("%PDF-1.7");
		const page = {
			goto: vi.fn().mockResolvedValue({
				ok: () => true,
				status: () => 200,
				headerValue: vi.fn().mockResolvedValue("application/json"),
				body: vi.fn().mockResolvedValue(pdf),
			}),
			evaluate: vi.fn(),
			content: vi.fn(),
			close: vi.fn().mockResolvedValue(undefined),
		} as unknown as Page;
		const strategy = new BrowserFetchStrategy({
			newPage: vi.fn().mockResolvedValue(page),
		} as unknown as Browser);

		await expect(
			strategy.fetch("https://example.com/download", config),
		).resolves.toEqual({ data: pdf, contentType: "application/pdf" });
		expect(page.evaluate).not.toHaveBeenCalled();
	});

	test("rejects HTML when a response claims to be a PDF", async () => {
		const page = {
			goto: vi.fn().mockResolvedValue({
				ok: () => true,
				status: () => 200,
				headerValue: vi.fn().mockResolvedValue("application/pdf"),
				body: vi.fn().mockResolvedValue(Buffer.from("<!DOCTYPE html>")),
			}),
			evaluate: vi.fn().mockResolvedValue(undefined),
			content: vi.fn(),
			close: vi.fn().mockResolvedValue(undefined),
		} as unknown as Page;
		const strategy = new BrowserFetchStrategy({
			newPage: vi.fn().mockResolvedValue(page),
		} as unknown as Browser);

		await expect(
			strategy.fetch("https://example.com/download", config),
		).rejects.toThrow("Expected a PDF response but received HTML");
		expect(page.content).not.toHaveBeenCalled();
	});
});
