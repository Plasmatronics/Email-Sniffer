import { DomainFinderConfig } from "../../src";

const domainAmounts = [1, 2];

export const optimalDomainCountConfigs: DomainFinderConfig[] =
	domainAmounts.map((domainAmount) => {
		return {
			numDomainsToReturn: domainAmount,
		};
	});
