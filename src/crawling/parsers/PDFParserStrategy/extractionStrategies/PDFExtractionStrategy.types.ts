import { PDFParse } from "pdf-parse";
import { ParsedResults } from "../../parserStrategy.types";

export interface TextPageInput {
	type: "text";
	text: string;
	links: readonly string[];
}

export type PageRenderer = (pageNumber: number) => Promise<Buffer>;

export interface OCRPageInput {
	type: "ocr";
	renderPage: PageRenderer;
	pageNumber: number;
	links: readonly string[];
}

export type PDFExtractable = TextPageInput | OCRPageInput;

export interface PDFPageContext {
	pageNumber: number;
	text: string;
	links: readonly string[];
	renderPage: PageRenderer;
}

export type PDFExtraction = Omit<ParsedResults, "errors">;

export interface PDFExtractionStrategy {
	prepare: (context: PDFPageContext) => PDFExtractable;
	supports: (text: string) => boolean;
	extract: (input: PDFExtractable) => Promise<PDFExtraction>;
}
