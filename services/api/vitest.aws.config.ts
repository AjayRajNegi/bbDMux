import { defineConfig } from "vitest/config";

// Tests against the real AWS `test` environment (`*.aws.test.ts`). They need credentials
// and network, so neither `test` nor `test:integration` runs them, and CI doesn't yet.
export default defineConfig({
	test: {
		include: ["src/**/*.aws.test.ts"],
		fileParallelism: false,
		// Real round trips to S3, including a 5 MiB part upload.
		testTimeout: 60_000,
	},
});
