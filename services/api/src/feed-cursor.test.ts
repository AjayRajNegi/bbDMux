import { describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor } from "./feed-cursor";

const cursor = {
	createdAt: new Date("2026-12-23T12:00:00.123Z"),
	id: "0190a3c4-7b2e-7c1d-9f00-1a2b3c4d5e6f",
};

function base64url(text: string): string {
	return Buffer.from(text, "utf8").toString("base64url");
}

describe("feed cursor", () => {
	it("round-trips, to the millisecond", () => {
		expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
	});

	it("is base64url, safe in a query string without escaping", () => {
		expect(encodeCursor(cursor)).toMatch(/^[A-Za-z0-9_-]+$/);
	});

	it.each([
		["garbage", "%%%not-a-cursor"],
		["base64 of non-JSON", base64url("hello")],
		["JSON missing id", base64url(JSON.stringify({ createdAt: 1 }))],
		["a non-UUID id", base64url(JSON.stringify({ createdAt: 1, id: "nope" }))],
		["an ISO createdAt", base64url(JSON.stringify({ ...cursor, createdAt: "2026-12-23" }))],
		["a fractional createdAt", base64url(JSON.stringify({ createdAt: 1.5, id: cursor.id }))],
		[
			"a createdAt past the Date range",
			base64url(JSON.stringify({ createdAt: 9e15, id: cursor.id })),
		],
		["an extra field", base64url(JSON.stringify({ createdAt: 1, id: cursor.id, admin: true }))],
	])("decodes %s to null", (_name, value) => {
		expect(decodeCursor(value)).toBeNull();
	});
});
