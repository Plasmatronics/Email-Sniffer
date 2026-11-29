import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		exclude: [
			...configDefaults.exclude,
			"**/*.integration.test.ts",
			"**/*.smoke.test.ts",
			"**/*.benchmark.test.ts",
		],
		clearMocks: true,
		passWithNoTests: true,
	},
});
