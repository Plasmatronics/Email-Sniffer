import { MinHeap } from "mnemonist";
import dns from "node:dns/promises";
import type { MxRecord } from "node:dns";
import { extractDomain } from "../../utils";
import { logger } from "../../infrastructure";

export const MAX_RECORDS = 5;
export const MIN_RECORDS = 1;
export const NUM_RECORDS_DEFAULT = 3;

export class MXRecordRetriever {
	private readonly serviceName = "MXRecordRetriever";

	private numRecordsToReturn: number;

	constructor(maxRecords: number = NUM_RECORDS_DEFAULT) {
		this.numRecordsToReturn = this.clampRecordsCap(maxRecords);
	}

	private clampRecordsCap(unverifiedRecordsCap: number): number {
		const normalizedCap = Number.isNaN(unverifiedRecordsCap)
			? NUM_RECORDS_DEFAULT
			: Math.floor(unverifiedRecordsCap);
		return Math.min(Math.max(MIN_RECORDS, normalizedCap), MAX_RECORDS);
	}

	async findMXRecords(domain: string): Promise<string[]> {
		const startTime = Date.now();
		const childLogger = logger.child({
			serviceName: this.serviceName,
			domain,
		});
		childLogger.debug("Starting MX lookup");

		const destinationDomain = extractDomain(domain);
		if (!destinationDomain) {
			childLogger.warn(
				{ durationMs: Date.now() - startTime },
				"MX lookup failed because the domain is malformed",
			);
			return [];
		}

		let res: MxRecord[];
		try {
			res = await dns.resolveMx(destinationDomain);
			if (!res.length) throw new Error("No MXRecords Found for this domain");
		} catch (error) {
			childLogger.error(
				{ err: error, durationMs: Date.now() - startTime },
				"MX lookup failed",
			);

			throw new Error(
				`An error occurred whilst searching for MXRecords: ${error instanceof Error ? error.message : "An unknown error has occurred."}`,
				{ cause: error },
			);
		}

		const highestPriorityRecords: string[] = [];
		const minHeap = MinHeap.from(
			res.filter((record) => record.exchange !== "." && record.exchange !== ""),
			(a: MxRecord, b: MxRecord) => a.priority - b.priority,
		);
		for (let i = 0; i < this.numRecordsToReturn; i++) {
			if (minHeap.size) highestPriorityRecords.push(minHeap.pop()!.exchange);
		}

		childLogger.debug(
			{
				records: highestPriorityRecords.length,
				durationMs: Date.now() - startTime,
			},
			"MX lookup completed",
		);
		return highestPriorityRecords;
	}
}
