import { appendFileSync } from "node:fs";

export function log(message: string, logPath: string): void {
	try {
		appendFileSync(logPath, `[${new Date().toISOString()}] ${message}\n`);
	} catch (err: unknown) {
		throw new Error(
			`Error logging benchmark result: ${err instanceof Error ? err.message : "An unknown error has occurred"}`,
			{ cause: err },
		);
	}
}
