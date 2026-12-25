import { describe, expect, it } from "vitest";
import { z } from "zod";
import { newVideoId } from "./ids";
import { isVideoId } from "./keys";

describe("newVideoId", () => {
	it("returns a lower-case UUID that passes isVideoId", () => {
		const id = newVideoId();
		expect(isVideoId(id)).toBe(true);
		expect(id).toBe(id.toLowerCase());
	});

	it("passes zod's z.uuid(), which the response schemas use", () => {
		expect(z.uuid().safeParse(newVideoId()).success).toBe(true);
	});

	it("sets version 7 and the RFC 9562 variant bits (10xx)", () => {
		for (let i = 0; i < 100; i++) {
			const id = newVideoId();
			expect(id[14]).toBe("7");
			expect(["8", "9", "a", "b"]).toContain(id[19]);
		}
	});

	it("puts the millisecond timestamp in the first 48 bits", () => {
		const now = Date.UTC(2026, 11, 23, 12, 0, 0, 123);
		const hex = newVideoId(now).replaceAll("-", "").slice(0, 12);
		expect(Number.parseInt(hex, 16)).toBe(now);
	});

	it("sorts IDs from successive milliseconds in creation order", () => {
		const start = Date.UTC(2026, 0, 1);
		const ids = Array.from({ length: 50 }, (_, i) => newVideoId(start + i));
		expect([...ids].sort()).toEqual(ids);
	});

	it("does not repeat within one millisecond", () => {
		const now = Date.now();
		const ids = new Set(Array.from({ length: 1_000 }, () => newVideoId(now)));
		expect(ids.size).toBe(1_000);
	});
});
