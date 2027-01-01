import { configDotenv } from "dotenv";
import { defineConfig } from "vitest/config";

configDotenv({ path: "./.env" });

const liveBenchmarkEnabled = process.env.RUN_LIVE_BENCHMARK === "true";
if (!liveBenchmarkEnabled)
	console.warn("Benchmark tests skipped because RUN_LIVE_BENCHMARK is false.");

export default defineConfig({
	test: {
		include: liveBenchmarkEnabled ? ["**/*.benchmark.test.ts"] : [],
		clearMocks: true,
		passWithNoTests: true,
	},
});
