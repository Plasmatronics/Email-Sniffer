import { EmailGeneratorConfig } from "../../src";

const domainAmounts = [1, 2];

export const optimalDomainCountConfigs: EmailGeneratorConfig[] =
	domainAmounts.map((domainAmount) => {
		return {
			catchAllEmailLocalPart: "emailSnifferCatchAllTestingLocal",
			numDomainsToVerify: domainAmount,
		};
	});
