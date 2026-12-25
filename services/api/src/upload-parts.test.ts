import { MIB, PART_SIZE_BYTES } from "@bbdmux/shared";
import { describe, expect, it } from "vitest";
import type { UploadedPart } from "./storage/raw-uploads";
import { checkUploadedParts } from "./upload-parts";

const SIZE = 12 * MIB; // parts of 5, 5 and 2 MiB

function part(partNumber: number, sizeBytes: number): UploadedPart {
	return { partNumber, sizeBytes, etag: `"etag-${partNumber}"` };
}

const part1 = part(1, PART_SIZE_BYTES);
const part2 = part(2, PART_SIZE_BYTES);
const part3 = part(3, 2 * MIB);
const all = [part1, part2, part3];

describe("checkUploadedParts", () => {
	it("accepts every planned part at its planned size, in part-number order", () => {
		const shuffled = [part3, part1, part2];

		expect(checkUploadedParts(SIZE, shuffled)).toEqual({ kind: "complete", parts: all });
	});

	it("names a missing part", () => {
		expect(checkUploadedParts(SIZE, [part1, part2])).toEqual({
			kind: "incomplete",
			problems: [{ path: "parts.3", message: "Part 3 has not been uploaded" }],
		});
	});

	it("names a part of the wrong size", () => {
		const parts = [part1, part(2, PART_SIZE_BYTES - 1), part3];

		expect(checkUploadedParts(SIZE, parts)).toEqual({
			kind: "incomplete",
			problems: [
				{
					path: "parts.2",
					message: `Part 2 is ${PART_SIZE_BYTES - 1} bytes, expected ${PART_SIZE_BYTES}`,
				},
			],
		});
	});

	it("rejects a part beyond the plan", () => {
		expect(checkUploadedParts(SIZE, [...all, part(4, 1)])).toEqual({
			kind: "incomplete",
			problems: [{ path: "parts.4", message: "Part 4 was not expected" }],
		});
	});
});
