import { defineConfig } from "vitest/config";

// Unit tests only. Integration (`*.int.test.ts`) and AWS (`*.aws.test.ts`) tests have
// their own configs, so `test` never needs Docker or the cloud.
export default defineConfig({
	test: {
		include: ["src/**/*.test.ts"],
		exclude: ["src/**/*.int.test.ts", "src/**/*.aws.test.ts"],
	},
});
