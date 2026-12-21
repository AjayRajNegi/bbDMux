import { describe, expect, it } from "vitest";
import { MAX_PARTS } from "./limits";

describe("MAX_PARTS", () => {
	// A literal, not the formula from limits.ts: changing the upload or part size must
	// fail here so the change is noticed (the API's presign flow depends on this number).
	it("is 4", () => {
		expect(MAX_PARTS).toBe(4);
	});
});
