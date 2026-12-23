import { defineConfig } from "vitest/config";

// Integration tests only, against a real migrated Postgres from @bbdmux/db's harness
// (Testcontainers, or TEST_DATABASE_URL). Files share it, so they run one at a time.
export default defineConfig({
	test: {
		include: ["src/**/*.int.test.ts"],
		globalSetup: ["@bbdmux/db/testing/global-setup"],
		fileParallelism: false,
		// Pulling the image and starting the container can take a while on a cold machine.
		hookTimeout: 120_000,
	},
});
