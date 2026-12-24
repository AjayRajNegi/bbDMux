import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, MIB, PART_SIZE_BYTES } from "./limits";
import { planParts } from "./parts";

describe("planParts", () => {
	it("plans one part for a 1-byte file", () => {
		expect(planParts(1)).toEqual([{ partNumber: 1, sizeBytes: 1 }]);
	});

	it("plans one full part for exactly 5 MiB", () => {
		expect(planParts(5 * MIB)).toEqual([{ partNumber: 1, sizeBytes: 5 * MIB }]);
	});

	it("puts the remainder in a second part for 5 MiB + 1", () => {
		expect(planParts(5 * MIB + 1)).toEqual([
			{ partNumber: 1, sizeBytes: 5 * MIB },
			{ partNumber: 2, sizeBytes: 1 },
		]);
	});

	it("plans four full parts for the 20 MiB maximum", () => {
		expect(planParts(20 * MIB)).toEqual(
			[1, 2, 3, 4].map((partNumber) => ({ partNumber, sizeBytes: 5 * MIB })),
		);
	});

	it("sums to the size, numbers parts from 1, and only the last part is short", () => {
		// Deterministic spread of sizes, including every part boundary and its neighbours.
		const boundaries = [1, 2, 3, 4].flatMap((n) => [
			n * PART_SIZE_BYTES - 1,
			n * PART_SIZE_BYTES,
			n * PART_SIZE_BYTES + 1,
		]);
		const spread = Array.from({ length: 500 }, (_, i) => 1 + ((i * 7_919_993) % MAX_UPLOAD_BYTES));
		const sizes = [...boundaries, ...spread].filter(
			(size) => size >= 1 && size <= MAX_UPLOAD_BYTES,
		);

		for (const size of sizes) {
			const parts = planParts(size);
			expect(parts.reduce((sum, part) => sum + part.sizeBytes, 0)).toBe(size);
			expect(parts.map((part) => part.partNumber)).toEqual(parts.map((_, i) => i + 1));
			for (const part of parts.slice(0, -1)) {
				expect(part.sizeBytes).toBe(PART_SIZE_BYTES);
			}
			expect(parts.at(-1)?.sizeBytes).toBeGreaterThan(0);
		}
	});

	it.each([0, -1, 1.5, MAX_UPLOAD_BYTES + 1, Number.NaN])(
		"throws for an unvalidated size %s",
		(size) => {
			expect(() => planParts(size)).toThrow(/outside/);
		},
	);
});
