import { describe, expect, it } from "vitest";
import { allowedFrom, canTransition } from "./video-transitions";

// Every (from, to) pair, spelled out so the expected outcome of each is visible here,
// independent of the table in video-transitions.ts.
const PAIRS = [
	["PENDING_UPLOAD", "PENDING_UPLOAD", false],
	["PENDING_UPLOAD", "PROCESSING", true],
	["PENDING_UPLOAD", "READY", false],
	["PENDING_UPLOAD", "FAILED", false],
	["PROCESSING", "PENDING_UPLOAD", false],
	["PROCESSING", "PROCESSING", true],
	["PROCESSING", "READY", true],
	["PROCESSING", "FAILED", true],
	["READY", "PENDING_UPLOAD", false],
	["READY", "PROCESSING", false],
	["READY", "READY", false],
	["READY", "FAILED", false],
	["FAILED", "PENDING_UPLOAD", false],
	["FAILED", "PROCESSING", false],
	["FAILED", "READY", false],
	["FAILED", "FAILED", false],
] as const;

describe("canTransition", () => {
	it.each(PAIRS)("%s → %s is %s", (from, to, allowed) => {
		expect(canTransition(from, to)).toBe(allowed);
	});
});

describe("allowedFrom", () => {
	it("never allows entering PENDING_UPLOAD", () => {
		expect(allowedFrom("PENDING_UPLOAD")).toEqual([]);
	});
});
