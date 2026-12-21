import { describe, expect, test, vi } from "vitest";
import {
	DEFAULT_WEBSITE_FETCHER_CONFIG,
	PlaywrightWebsiteFetcher,
} from "../../WebsiteFetcher";
import { TesseractOCRClient } from "../../../integrations";
import { LinkExtractor } from "../../../processing";
import { OCRExtractionStrategy } from "./extractionStrategies/OCRExtractionStrategy";
import { TextExtractionStrategy } from "./extractionStrategies/TextExtractionStrategy";
import { PDFParserStrategy } from "./PDFParserStrategy";
import { loadEnv, ocrPdfExtractionStrategyConfig } from "../../../config";

const { pdfParserSmokeTestLiveUrl } = loadEnv();

function createPdfFixture(): Buffer {
	const contentStream =
		"BT /F1 12 Tf 72 720 Td (Visit https://example.com/contact) Tj ET";
	const objects = [
		"<< /Type /Catalog /Pages 2 0 R >>",
		"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
		"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R /Annots [6 0 R] >>",
		"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
		`<< /Length ${Buffer.byteLength(contentStream)} >>\nstream\n${contentStream}\nendstream`,
		"<< /Type /Annot /Subtype /Link /Rect [72 700 240 725] /Border [0 0 0] /A << /S /URI /URI (https://example.com/contact) >> >>",
	];
	let pdf = "%PDF-1.4\n";
	const offsets = objects.map((object, index) => {
		const offset = Buffer.byteLength(pdf);
		pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
		return offset;
	});
	const xrefOffset = Buffer.byteLength(pdf);
	const xrefEntries = offsets
		.map((offset) => `${offset.toString().padStart(10, "0")} 00000 n `)
		.join("\n");

	pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${xrefEntries}\n`;
	pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`;
	pdf += `startxref\n${xrefOffset}\n%%EOF`;

	return Buffer.from(pdf);
}

describe("PDFParserStrategy integration", () => {
	test("extracts text and links from a real PDF", async () => {
		const linkExtractor = new LinkExtractor();
		const ocrStrategy = new OCRExtractionStrategy(
			{ maxTextDensity: 0, minPassingConfidence: 50 },
			{ recognize: vi.fn() },
			linkExtractor,
		);
		const textStrategy = new TextExtractionStrategy(linkExtractor);
		const strategy = new PDFParserStrategy(textStrategy, ocrStrategy);

		const result = await strategy.parse(createPdfFixture());

		expect(result).toEqual({
			text: "Visit https://example.com/contact",
			links: ["https://example.com/contact"],
			errors: [],
		});
	});

	test.skipIf(!pdfParserSmokeTestLiveUrl)(
		"fetches and processes a live PDF with pdf-parse",
		async () => {
			const linkExtractor = new LinkExtractor();
			const textStrategy = new TextExtractionStrategy(linkExtractor);
			let fetcher: PlaywrightWebsiteFetcher | undefined = undefined;
			let ocrClient: TesseractOCRClient | undefined = undefined;

			try {
				ocrClient = await TesseractOCRClient.create({
					workerCap: 1,
					cachePath: ".cache/tesseract",
				});
				fetcher = await PlaywrightWebsiteFetcher.createFetcher({
					headless: true,
				});

				const ocrStrategy = new OCRExtractionStrategy(
					ocrPdfExtractionStrategyConfig,
					ocrClient,
					linkExtractor,
				);
				const strategy = new PDFParserStrategy(textStrategy, ocrStrategy);
				const fetched = await fetcher.fetch(pdfParserSmokeTestLiveUrl!, {
					...DEFAULT_WEBSITE_FETCHER_CONFIG,
					timeout: 15_000,
				});
				const result = await strategy.parse(fetched.data);

				expect(fetched.contentType).toBe("application/pdf");
				expect(fetched.data.subarray(0, 5).toString()).toBe("%PDF-");
				expect(result.text.trim().length).toBeGreaterThan(0);
				expect(result.errors).toEqual([]);
			} finally {
				if (fetcher) await fetcher.close();
				if (ocrClient) await ocrClient.shutdownScheduler();
			}
		},
		100_000,
	);
});
