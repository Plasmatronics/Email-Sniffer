import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { PDFParse } from "pdf-parse";
import { describe, expect, test } from "vitest";
import { TesseractOCRClient } from "./TesseractOCR";

const cachePath = ".cache/tesseract";

describe("TesseractOCR integration", () => {
	test("recognizes text from a runtime-generated PDF page", async () => {
		const pdfDocument = await PDFDocument.create();
		const page = pdfDocument.addPage([612, 792]);
		const font = await pdfDocument.embedFont(StandardFonts.Helvetica);
		page.drawText("OCR INTEGRATION TEST", {
			x: 72,
			y: 700,
			size: 32,
			font,
			color: rgb(0, 0, 0),
		});

		const parser = new PDFParse({
			data: Buffer.from(await pdfDocument.save()),
		});
		const client = await TesseractOCRClient.create({ workerCap: 1, cachePath });

		try {
			const screenshotResult = await parser.getScreenshot({
				partial: [1],
				imageBuffer: true,
				imageDataUrl: false,
			});
			const pngBuffer = Buffer.from(screenshotResult.pages[0].data);

			const result = await client.recognize(pngBuffer);

			expect(result.text.replace(/\s+/g, " ").trim()).toContain(
				"OCR INTEGRATION TEST",
			);
			expect(result.confidence).toBeGreaterThan(0);
		} finally {
			await client.shutdownScheduler();
			await parser.destroy();
		}
	}, 50_000);
});
