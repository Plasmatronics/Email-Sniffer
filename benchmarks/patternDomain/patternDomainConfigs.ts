import { EmailGeneratorConfig } from "../../src";

const domainAmounts = [1, 3];
const patternAmounts = [3, 5, 7, 10, 15];

export const patternDomainConfigArr: EmailGeneratorConfig[] =
	domainAmounts.flatMap((domainAmount) => {
		return patternAmounts.map((patternAmount) => {
			return {
				catchAllEmailLocalPart: "emailSnifferCatchAllTestingLocal",
				numPatternsToVerify: patternAmount,
				numDomainsToVerify: domainAmount,
			};
		});
	});
