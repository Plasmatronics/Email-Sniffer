import { describe, expect, test, vi } from "vitest";
import { LinkExtractor } from "../../../../../processing";
import type { PDFPageContext } from "../PDFExtractionStrategy.types";
import { TextExtractionStrategy } from "./TextExtractionStrategy";

const createContext = (
	overrides: Partial<PDFPageContext> = {},
): PDFPageContext => ({
	pageNumber: 1,
	text: "Visit https://example.com/contact",
	links: [],
	renderPage: vi.fn(),
	...overrides,
});

describe("TextExtractionStrategy", () => {
	test("supports text pages", () => {
		const strategy = new TextExtractionStrategy(new LinkExtractor());

		expect(strategy.supports("")).toBe(true);
	});

	test("prepares text input without invoking the page renderer", () => {
		const renderer = vi.fn();
		const strategy = new TextExtractionStrategy(new LinkExtractor());

		const input = strategy.prepare(
			createContext({ renderPage: renderer, links: ["https://example.com"] }),
		);

		expect(input).toEqual({
			type: "text",
			text: "Visit https://example.com/contact",
			links: ["https://example.com"],
		});
		expect(renderer).not.toHaveBeenCalled();
	});

	test("merges embedded and text-extracted links", async () => {
		const linkExtractor = {
			extractLinks: vi.fn().mockReturnValue(["https://example.com/contact"]),
		} as unknown as LinkExtractor;
		const strategy = new TextExtractionStrategy(linkExtractor);
		const input = strategy.prepare(
			createContext({ links: ["https://example.com/contact"] }),
		);

		const result = await strategy.extract(input);

		expect(result).toEqual({
			text: "Visit https://example.com/contact",
			links: ["https://example.com/contact"],
		});
	});

	test("rejects OCR input", async () => {
		const strategy = new TextExtractionStrategy(new LinkExtractor());

		await expect(
			strategy.extract({
				type: "ocr",
				pageNumber: 1,
				links: [],
				renderPage: vi.fn(),
			}),
		).rejects.toThrow("Invalid input for TextExtractionStrategy");
	});
});
