import { isPdfBuffer } from "./isPdfBuffer";

export type ResponseDocumentType = "pdf" | "html" | "unknown";

export function getResponseDocumentType(
	contentType: string | null,
	body: Buffer,
): ResponseDocumentType {
	if (isPdfBuffer(body)) return "pdf";

	const mediaType = contentType?.split(";", 1)[0].trim().toLowerCase();
	if (mediaType === "text/html" || mediaType === "application/xhtml+xml")
		return "html";

	const prefix = body.toString("utf8", 0, 512).trimStart().toLowerCase();
	if (
		prefix.startsWith("<!doctype html") ||
		prefix.startsWith("<html") ||
		prefix.startsWith("<head") ||
		prefix.startsWith("<body")
	)
		return "html";

	return "unknown";
}
