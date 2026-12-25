import { defineConfig } from "vitest/config";

// Tests against the real AWS `test` environment (`*.aws.test.ts`). They need credentials
// and network, so neither `test` nor `test:integration` runs them, and CI doesn't yet.
// The end-to-end upload test also needs the integration tests' Postgres (Testcontainers,
// or TEST_DATABASE_URL); files share it, so they run one at a time.
export default defineConfig({
	test: {
		include: ["src/**/*.aws.test.ts"],
		globalSetup: ["@bbdmux/db/testing/global-setup"],
		fileParallelism: false,
		// Pulling the image and starting the container can take a while on a cold machine.
		hookTimeout: 120_000,
		// Real round trips to S3, including a 5 MiB part upload.
		testTimeout: 60_000,
	},
});
