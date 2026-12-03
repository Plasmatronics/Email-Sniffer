import {
	appendFileSync,
	existsSync,
	readFileSync,
	truncateSync,
} from "node:fs";

export interface BenchmarkCheckpoint {
	benchmarkParam: string;
	companyUrl: string;
	matched: boolean;
}

export function saveCheckpoint(
	benchmarkParam: string,
	companyUrl: string,
	matched: boolean,
	checkpointPath: string,
): void {
	try {
		appendFileSync(
			checkpointPath,
			`${JSON.stringify({ benchmarkParam, companyUrl, matched })}\n`,
		);
	} catch (err: unknown) {
		throw new Error(
			`Error saving checkpoint: ${err instanceof Error ? err.message : "An unknown error has occurred"}`,
			{ cause: err },
		);
	}
}

export function hydrateCheckpointMap(
	map: Record<string, boolean>,
	checkpointPath: string,
): void {
	if (!existsSync(checkpointPath)) return;

	const content = readFileSync(checkpointPath);
	const validBytes = content.lastIndexOf("\n") + 1;

	if (validBytes < content.length) {
		truncateSync(checkpointPath, validBytes);

		console.warn("Removed corrupted checkpoint line from end of file");
	}

	const lines = content
		.subarray(0, validBytes)
		.toString("utf-8")
		.split("\n")
		.filter(Boolean);

	for (const line of lines) {
		const checkpoint: BenchmarkCheckpoint = JSON.parse(line);
		const key = `${checkpoint.benchmarkParam}-${checkpoint.companyUrl}`;
		map[key] = checkpoint.matched;
	}
}
