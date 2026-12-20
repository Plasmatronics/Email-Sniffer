const LINK_REGEX =
	/(?:(?:https?|hxxps?):\/\/|www\.)[^\s<>"']+|mailto:[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

const TRAILING_PUNCTUATION_REGEX = /[.,!?;:)\]}]+$/;
const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

export class LinkExtractor {
	extractLinks(text: string): string[] {
		const links = new Set<string>();

		for (const match of text.matchAll(LINK_REGEX)) {
			const link = this.normalizeAndValidate(match[0]);
			if (link) links.add(link);
		}

		return [...links];
	}

	private normalizeAndValidate(candidate: string): string {
		const trimmedCandidate = candidate
			.trim()
			.replace(TRAILING_PUNCTUATION_REGEX, "");
		const normalizedCandidate = this.normalize(trimmedCandidate);

		try {
			const url = new URL(normalizedCandidate);
			if (!ALLOWED_PROTOCOLS.has(url.protocol)) return "";

			return url.href;
		} catch {
			return "";
		}
	}

	private normalize(candidate: string): string {
		if (/^hxxps?:\/\//i.test(candidate))
			return candidate.replace(/^hxxp/i, "http");

		if (/^www\./i.test(candidate)) return `https://${candidate}`;

		return candidate;
	}
}
