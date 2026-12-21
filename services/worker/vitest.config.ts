import { defineConfig } from "vitest/config";

// Unit tests only. Integration tests (`*.int.test.ts`) get their own config in Task 2.3,
// so `test` never needs Docker or the cloud.
export default defineConfig({
	test: {
		include: ["src/**/*.test.ts"],
		exclude: ["src/**/*.int.test.ts"],
	},
});
