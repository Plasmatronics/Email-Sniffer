import { describe, expect, test, vi } from "vitest";
import type {
	EmailInferenceRequest,
	SuccessfulEmailInferenceResults,
} from "./EmailGenerator.types";
import type { DomainFinder, DomainSearchResults } from "../../domain";
import { EmailPattern, type PatternFinder } from "../../patterns";
import { EmailGenerator } from "./EmailGenerator";

const domainSearchResults: DomainSearchResults = {
	domainResults: [],
	patternMaps: new Map(),
	serpConducted: false,
};

const successfulResult: SuccessfulEmailInferenceResults = {
	catchAll: "not-catch-all",
	confidence: 90,
	success: true,
	pattern: EmailPattern.FirstNameLastName,
	inferredEmail: "alice.smith@example.com",
};

function createGenerator(
	findDomains = vi
		.fn<DomainFinder["findDomains"]>()
		.mockResolvedValue(domainSearchResults),
	findPatterns = vi
		.fn<PatternFinder["findPatterns"]>()
		.mockResolvedValue(successfulResult),
) {
	const domainFinder = { findDomains } as unknown as DomainFinder;
	const patternFinder = { findPatterns } as unknown as PatternFinder;

	return {
		generator: new EmailGenerator(domainFinder, patternFinder),
		findDomains,
		findPatterns,
	};
}

describe("EmailGenerator", () => {
	test("passes normalized company data to both collaborators", async () => {
		const { generator, findDomains, findPatterns } = createGenerator();
		const request: EmailInferenceRequest = {
			firstName: "alice",
			lastName: "smith",
			companyUrl: "example.com/contact",
		};

		const result = await generator.inferEmail(request);

		expect(result).toEqual(successfulResult);
		expect(findDomains).toHaveBeenCalledWith("https://example.com/");
		expect(findPatterns).toHaveBeenCalledWith(domainSearchResults, {
			...request,
			companyUrl: "https://example.com/",
		});
	});

	test("rejects a malformed company URL without invoking collaborators", async () => {
		const { generator, findDomains, findPatterns } = createGenerator();

		const result = await generator.inferEmail({
			firstName: "alice",
			lastName: "smith",
			companyUrl: "not a URL",
		});

		expect(result).toEqual({
			success: false,
			reason: "companyUrl is not syntactically correct.",
		});
		expect(findDomains).not.toHaveBeenCalled();
		expect(findPatterns).not.toHaveBeenCalled();
	});

	test("returns a failure when domain discovery throws", async () => {
		const findDomains = vi
			.fn<DomainFinder["findDomains"]>()
			.mockRejectedValue(new Error("domain failed"));
		const { generator, findPatterns } = createGenerator(findDomains);

		const result = await generator.inferEmail({
			firstName: "alice",
			lastName: "smith",
			companyUrl: "example.com",
		});

		expect(result).toEqual({ success: false, reason: "domain failed" });
		expect(findPatterns).not.toHaveBeenCalled();
	});

	test("returns a failure when all pattern strategies fail", async () => {
		const findPatterns = vi
			.fn<PatternFinder["findPatterns"]>()
			.mockRejectedValue(
				new AggregateError(
					["SMTP pattern inference failed", "Web pattern inference failed"],
					"Pattern search failed with all applicable strategies",
				),
			);
		const { generator } = createGenerator(undefined, findPatterns);

		await expect(
			generator.inferEmail({
				firstName: "alice",
				lastName: "smith",
				companyUrl: "example.com",
			}),
		).resolves.toEqual({
			success: false,
			reason: "Pattern search failed with all applicable strategies",
		});
	});
});
