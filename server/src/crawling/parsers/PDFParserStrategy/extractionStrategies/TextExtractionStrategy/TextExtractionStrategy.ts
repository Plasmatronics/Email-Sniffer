import { LinkExtractor } from "../../../../../processing";
import {
	PDFExtractable,
	PDFExtraction,
	PDFPageContext,
} from "../PDFExtractionStrategy.types";

export class TextExtractionStrategy {
	constructor(private readonly linkExtractor: LinkExtractor) {}

	prepare(context: PDFPageContext): PDFExtractable {
		const { text, links } = context;
		return { links, type: "text", text };
	}

	supports(text: string): boolean {
		return text.length >= 0;
	}

	async extract(input: PDFExtractable): Promise<PDFExtraction> {
		if (input.type !== "text")
			throw new Error("Invalid input for TextExtractionStrategy");

		const { text, links } = input;
		const linksSet = new Set<string>(links);

		const extractedLinks = this.linkExtractor.extractLinks(text);
		for (const link of extractedLinks) linksSet.add(link);

		return { text, links: [...linksSet] };
	}
}
