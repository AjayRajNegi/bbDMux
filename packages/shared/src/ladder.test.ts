import { describe, expect, it } from "vitest";
import { LADDER } from "./ladder";

describe("LADDER", () => {
	// Module 5's rung selection walks the ladder in order and relies on this.
	it("is sorted by ascending height", () => {
		const heights = LADDER.map((rung) => rung.height);
		expect(heights).toEqual([...heights].sort((a, b) => a - b));
	});
});
