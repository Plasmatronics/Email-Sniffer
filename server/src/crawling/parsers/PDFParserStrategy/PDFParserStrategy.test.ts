import { beforeEach, describe, expect, test, vi } from "vitest";
import { PDFParserStrategy } from "./PDFParserStrategy";
import type {
	PDFExtractable,
	PDFExtraction,
	PDFExtractionStrategy,
	PDFPageContext,
} from "./extractionStrategies";

const { destroy, getInfo, getText, PDFParse } = vi.hoisted(() => ({
	destroy: vi.fn(),
	getInfo: vi.fn(),
	getText: vi.fn(),
	PDFParse: vi.fn(),
}));

vi.mock("pdf-parse", () => ({ PDFParse }));

const createTextStrategy = (
	extract: (input: PDFExtractable) => Promise<PDFExtraction> = async (
		input,
	) => {
		if (input.type !== "text") throw new Error("Expected text input");
		return { text: input.text, links: [...input.links] };
	},
): PDFExtractionStrategy => ({
	supports: vi.fn().mockReturnValue(true),
	prepare: vi.fn((context: PDFPageContext) => ({
		links: context.links,
		type: "text" as const,
		text: context.text,
	})),
	extract: vi.fn(extract),
});

const createOcrStrategy = (): PDFExtractionStrategy => ({
	supports: vi.fn().mockReturnValue(false),
	prepare: vi.fn(),
	extract: vi.fn(),
});

const createParserStrategy = (
	textStrategy: PDFExtractionStrategy = createTextStrategy(),
	ocrStrategy: PDFExtractionStrategy = createOcrStrategy(),
) => new PDFParserStrategy(textStrategy, ocrStrategy);

describe("PDFParserStrategy", () => {
	beforeEach(() => {
		vi.resetAllMocks();
		PDFParse.mockImplementation(function () {
			return { destroy, getInfo, getText };
		});
		destroy.mockResolvedValue(undefined);
		getInfo.mockResolvedValue({ pages: [] });
		getText.mockResolvedValue({ pages: [] });
	});

	test.each([
		"application/pdf",
		"APPLICATION/PDF",
		"application/pdf; charset=binary",
	])("supports the PDF content type %s", (contentType) => {
		const strategy = createParserStrategy();

		expect(strategy.supports(contentType)).toBe(true);
	});

	test.each(["text/html", "application/json", "application/pdfx"])(
		"does not support the non-PDF content type %s",
		(contentType) => {
			const strategy = createParserStrategy();

			expect(strategy.supports(contentType)).toBe(false);
		},
	);

	test("extracts text and embedded links from every page", async () => {
		const textStrategy = createTextStrategy();
		const strategy = createParserStrategy(textStrategy);
		getText.mockResolvedValue({
			pages: [{ text: "First page" }, { text: "Second page" }],
		});
		getInfo.mockResolvedValue({
			pages: [
				{
					pageNumber: 1,
					links: [{ url: "https://example.com/first" }],
				},
				{
					pageNumber: 2,
					links: [{ url: "https://example.com/second" }],
				},
			],
		});

		const result = await strategy.parse(Buffer.from("pdf content"));

		expect(result).toEqual({
			text: "First page\n\nSecond page",
			links: ["https://example.com/first", "https://example.com/second"],
			errors: [],
		});
	});

	test("continues parsing later pages after a page extraction fails", async () => {
		const textStrategy = createTextStrategy(async (input) => {
			if (input.type !== "text") throw new Error("Expected text input");
			if (input.text === "First page") throw new Error("Extraction failed");
			return { text: input.text, links: [] };
		});
		const strategy = createParserStrategy(textStrategy);
		getText.mockResolvedValue({
			pages: [{ text: "First page" }, { text: "Second page" }],
		});
		getInfo.mockResolvedValue({
			pages: [
				{ pageNumber: 1, links: [] },
				{ pageNumber: 2, links: [] },
			],
		});

		const result = await strategy.parse(Buffer.from("pdf content"));

		expect(result.text).toBe("Second page");
		expect(result.errors).toHaveLength(1);
	});

	test("records an error when no extraction strategy supports a page", async () => {
		const unsupportedStrategy = createTextStrategy();
		vi.mocked(unsupportedStrategy.supports).mockReturnValue(false);
		const strategy = createParserStrategy(unsupportedStrategy);
		getText.mockResolvedValue({ pages: [{ text: "Page text" }] });
		getInfo.mockResolvedValue({ pages: [{ pageNumber: 3, links: [] }] });

		const result = await strategy.parse(Buffer.from("pdf content"));

		expect(result.errors[0].message).toContain(
			"Unable to find appropriate strategy",
		);
	});

	test("passes the PDF buffer to the parser", async () => {
		const strategy = createParserStrategy();
		const content = Buffer.from("pdf content");

		await strategy.parse(content);

		expect(PDFParse).toHaveBeenCalledWith({ data: content });
	});

	test("requests page link information", async () => {
		const strategy = createParserStrategy();

		await strategy.parse(Buffer.from("pdf content"));

		expect(getInfo).toHaveBeenCalledWith({ parsePageInfo: true });
	});

	test("destroys the parser after parsing succeeds", async () => {
		const strategy = createParserStrategy();

		await strategy.parse(Buffer.from("pdf content"));

		expect(destroy).toHaveBeenCalledOnce();
	});

	test("destroys the parser after parsing fails", async () => {
		const strategy = createParserStrategy();
		getText.mockRejectedValue(new Error("Invalid PDF"));

		await expect(strategy.parse(Buffer.from("invalid"))).rejects.toThrow(
			"Invalid PDF",
		);
		expect(destroy).toHaveBeenCalledOnce();
	});
});
