import { defineConfig } from "vitest/config";

// Integration tests only. They share one migrated database, so files run one at a time.
export default defineConfig({
	test: {
		include: ["src/**/*.int.test.ts"],
		globalSetup: ["./src/testing/global-setup.ts"],
		fileParallelism: false,
		// Pulling the image and starting the container can take a while on a cold machine.
		hookTimeout: 120_000,
	},
});
