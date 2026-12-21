import { PDFParse } from "pdf-parse";
import { ParsedResults, ParserStrategy } from "../parserStrategy.types";
import {
	PDFExtractable,
	PDFExtractionStrategy,
	PDFPageContext,
} from "./extractionStrategies";

export interface PreparedExtraction {
	strategy: PDFExtractionStrategy;
	input: PDFExtractable;
}

export class PDFParserStrategy implements ParserStrategy {
	constructor(
		private readonly textExtractionStrategy: PDFExtractionStrategy,
		private readonly ocrExtractionStrategy: PDFExtractionStrategy,
	) {}

	supports(contentType: string): boolean {
		return contentType.split(";")[0].trim().toLowerCase() === "application/pdf";
	}

	async parse(content: Buffer): Promise<ParsedResults> {
		const parser = new PDFParse({ data: content });
		const renderPage = async (
			pageNumber: number,
			scale: number,
		): Promise<Buffer> => {
			const result = await parser.getScreenshot({
				partial: [pageNumber],
				imageBuffer: true,
				imageDataUrl: false,
				scale: scale,
			});

			return Buffer.from(result.pages[0].data);
		};

		try {
			const parsedLinksSet = new Set<string>();
			const parsedTextPages: Array<ParsedResults["text"]> = [];
			const errors: Error[] = [];

			const textResult = await parser.getText();
			const infoResult = await parser.getInfo({ parsePageInfo: true });

			for (const [index, pageInfo] of infoResult.pages.entries()) {
				const context: PDFPageContext = {
					pageNumber: pageInfo.pageNumber,
					text: textResult.pages[index].text,
					links: pageInfo.links.map(({ url }) => url),
					renderPage,
				};

				const preparedExtraction = this.prepareStrategy(context);
				if (!preparedExtraction) {
					errors.push(
						new Error("Unable to find appropriate strategy for extraction"),
					);
					continue;
				}

				try {
					const { links: extractedLinks, text: extractedText } =
						await preparedExtraction.strategy.extract(preparedExtraction.input);

					for (const link of extractedLinks) parsedLinksSet.add(link);
					parsedTextPages.push(extractedText);
				} catch (err: unknown) {
					errors.push(
						new Error(
							`An error occurred on page ${pageInfo.pageNumber}: ${err instanceof Error ? err.message : "An unknown error occurred"}`,
							{ cause: err },
						),
					);
				}
			}

			return {
				links: [...parsedLinksSet],
				text: parsedTextPages.join("\n\n"),
				errors,
			};
		} finally {
			await parser.destroy();
		}
	}

	private prepareStrategy(
		context: PDFPageContext,
	): PreparedExtraction | undefined {
		for (const strategy of [
			this.ocrExtractionStrategy,
			this.textExtractionStrategy,
		]) {
			if (strategy.supports(context.text))
				return { strategy, input: strategy.prepare(context) };
		}

		return undefined;
	}
}
