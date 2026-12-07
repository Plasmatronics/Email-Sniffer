import { PDFParse } from "pdf-parse";
import { PdfResultSummary } from "./pdfImageParsingUtility.benchmark.test";

const minimumImageDimension = 500;

export class PdfImageParsingUtility {
	async inspect(
		content: Buffer,
	): Promise<Omit<PdfResultSummary, "url" | "error">> {
		const parser = new PDFParse({ data: content });

		try {
			const infoResult = await parser.getInfo();
			const textResult = await parser.getText();
			const imageResult = await parser.getImage({
				imageBuffer: false,
				imageDataUrl: false,
			});
			const usefulImageCount = imageResult.pages.reduce(
				(count, page) =>
					count +
					page.images.filter(
						(image) =>
							image.width >= minimumImageDimension &&
							image.height >= minimumImageDimension,
					).length,
				0,
			);
			const imagePageCount = imageResult.pages.filter((page) =>
				page.images.some(
					(image) =>
						image.width >= minimumImageDimension &&
						image.height >= minimumImageDimension,
				),
			).length;
			const textDensityPerPage = textResult.pages.map((page) =>
				getMeaningfulCharacterCount(page.text),
			);
			const pageCount = infoResult.total || textResult.total;
			const totalMeaningfulCharacters = textDensityPerPage.reduce(
				(total, pageDensity) => total + pageDensity,
				0,
			);

			return {
				pageCount,
				imagePageCount,
				usefulImageCount,
				textDensityPerPage,
				averageTextDensity:
					pageCount > 0 ? totalMeaningfulCharacters / pageCount : 0,
			};
		} finally {
			await parser.destroy();
		}
	}
}

function getMeaningfulCharacterCount(text: string): number {
	return [...text].filter((character) => /[\p{L}\p{N}]/u.test(character))
		.length;
}
