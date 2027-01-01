import {
	PDFExtractable,
	PDFExtraction,
	PDFExtractionStrategy,
	PDFPageContext,
} from "../PDFExtractionStrategy.types";
import { OCRClient } from "../../../../../integrations";
import { LinkExtractor } from "../../../../../processing";

export interface OCRExtractionConfig {
	maxTextDensity: number;
	minPassingConfidence: number;
	maxControlCharacterRatio: number;
	screenshotScale: number;
}

const SUSPICIOUS_CONTROL_CHAR_REGEX = /[\x00-\x08\x0E-\x1F\x7F-\x9F]/g;

export class OCRExtractionStrategy implements PDFExtractionStrategy {
	constructor(
		private readonly config: OCRExtractionConfig,
		private readonly ocrClient: OCRClient,
		private readonly linkExtractor: LinkExtractor,
	) {}

	prepare(context: PDFPageContext): PDFExtractable {
		const { pageNumber, links, renderPage } = context;
		return { links, type: "ocr", renderPage, pageNumber };
	}

	supports(text: string): boolean {
		return (
			text.length <= this.config.maxTextDensity ||
			this.getControlCharacterRatio(text) > this.config.maxControlCharacterRatio
		);
	}

	async extract(input: PDFExtractable): Promise<PDFExtraction> {
		try {
			if (input.type !== "ocr")
				throw new Error("Invalid input for OCRExtractionStrategy");
			this.validateConfidenceCap(this.config.minPassingConfidence);

			const { links, pageNumber, renderPage } = input;
			const linksSet = new Set<string>(links);

			const renderResults = await renderPage(
				pageNumber,
				this.config.screenshotScale,
			);
			const { text, confidence } =
				await this.ocrClient.recognize(renderResults);
			if (confidence < this.config.minPassingConfidence)
				throw new Error(
					"Confidence score did not surpass the minimum configured amount",
				);

			const extractedLinks = this.linkExtractor.extractLinks(text);
			for (const link of extractedLinks) linksSet.add(link);

			return {
				links: [...linksSet],
				text,
			};
		} catch (err: unknown) {
			throw new Error(
				`An error occurred during extraction: ${err instanceof Error ? err.message : "An unknown error ocurred"}`,
				{ cause: err },
			);
		}
	}

	private validateConfidenceCap(confidence: number): void {
		if (Number.isNaN(confidence) || confidence < 0 || confidence > 100)
			throw new Error("Invalid configurable confidence cap");
	}

	private getControlCharacterRatio(text: string): number {
		if (!text.length) return 0;

		const controlCharacters = text.match(SUSPICIOUS_CONTROL_CHAR_REGEX) ?? [];
		return controlCharacters.length / text.length;
	}
}
