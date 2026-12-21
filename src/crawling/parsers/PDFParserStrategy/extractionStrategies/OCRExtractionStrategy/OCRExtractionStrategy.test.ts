import { describe, expect, test, vi } from "vitest";
import { LinkExtractor } from "../../../../../processing";
import type { PDFPageContext } from "../PDFExtractionStrategy.types";
import { OCRExtractionStrategy } from "./OCRExtractionStrategy";
import { ocrPdfExtractionStrategyConfig } from "../../../../../config";

const createContext = (
	overrides: Partial<PDFPageContext> = {},
): PDFPageContext => ({
	pageNumber: 2,
	text: "",
	links: ["https://example.com/embedded"],
	renderPage: vi.fn().mockResolvedValue(Buffer.from("png")),
	...overrides,
});

const createStrategy = (
	ocrClient = {
		recognize: vi.fn().mockResolvedValue({ text: "", confidence: 90 }),
	},
	linkExtractor = { extractLinks: vi.fn().mockReturnValue([]) },
) =>
	new OCRExtractionStrategy(
		ocrPdfExtractionStrategyConfig,
		ocrClient,
		linkExtractor as unknown as LinkExtractor,
	);

describe("OCRExtractionStrategy", () => {
	test("supports text at or below the configured density", () => {
		const strategy = createStrategy();

		expect(strategy.supports("1234567890")).toBe(true);
	});

	test("does not support text above the configured density", () => {
		const strategy = createStrategy();

		expect(
			strategy.supports(
				`This text is longer than ${ocrPdfExtractionStrategyConfig.maxTextDensity} long and contains no corrupted chars`,
			),
		).toBe(false);
	});

	test("supports long text above the corruption threshold", () => {
		const strategy = createStrategy();
		const controlCharacters = String.fromCharCode(0).repeat(3);

		expect(strategy.supports(`${controlCharacters}${"a".repeat(97)}`)).toBe(
			true,
		);
	});

	test("does not support text at the corruption threshold", () => {
		const strategy = createStrategy();
		const controlCharacters = String.fromCharCode(0).repeat(2);

		expect(strategy.supports(`${controlCharacters}${"a".repeat(98)}`)).toBe(
			false,
		);
	});

	test("does not count whitespace as corruption", () => {
		const strategy = createStrategy();

		expect(strategy.supports(`${" \n".repeat(50)}a`)).toBe(false);
	});

	test("prepares OCR input with the page renderer", () => {
		const renderer = vi.fn();
		const strategy = createStrategy();

		const input = strategy.prepare(createContext({ renderPage: renderer }));

		expect(input).toEqual({
			type: "ocr",
			pageNumber: 2,
			links: ["https://example.com/embedded"],
			renderPage: renderer,
		});
	});

	test("renders the page and extracts OCR text and links", async () => {
		const renderPage = vi.fn().mockResolvedValue(Buffer.from("png"));
		const recognize = vi.fn().mockResolvedValue({
			text: "Visit https://example.com/ocr",
			confidence: 90,
		});
		const extractLinks = vi.fn().mockReturnValue(["https://example.com/ocr"]);
		const strategy = createStrategy({ recognize }, { extractLinks });

		const result = await strategy.extract(
			strategy.prepare(createContext({ renderPage })),
		);

		expect(result).toEqual({
			text: "Visit https://example.com/ocr",
			links: ["https://example.com/embedded", "https://example.com/ocr"],
		});
		expect(renderPage).toHaveBeenCalledWith(2, 2);
		expect(recognize).toHaveBeenCalledWith(Buffer.from("png"));
	});

	test("rejects OCR below the configured confidence", async () => {
		const strategy = createStrategy({
			recognize: vi
				.fn()
				.mockResolvedValue({ text: "uncertain", confidence: 49 }),
		});

		await expect(
			strategy.extract(strategy.prepare(createContext())),
		).rejects.toThrow("Confidence score did not surpass");
	});

	test("rejects an invalid confidence configuration", async () => {
		const strategy = new OCRExtractionStrategy(
			{ ...ocrPdfExtractionStrategyConfig, minPassingConfidence: 101 },
			{ recognize: vi.fn() },
			new LinkExtractor(),
		);

		await expect(
			strategy.extract(strategy.prepare(createContext())),
		).rejects.toThrow("Invalid configurable confidence cap");
	});

	test("rejects text input", async () => {
		const strategy = createStrategy();

		await expect(
			strategy.extract({ type: "text", text: "", links: [] }),
		).rejects.toThrow("Invalid input for OCRExtractionStrategy");
	});
});
