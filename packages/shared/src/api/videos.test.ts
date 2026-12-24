import { describe, expect, it } from "vitest";
import { FEED_DEFAULT_LIMIT, MAX_UPLOAD_BYTES } from "../limits";
import {
	createVideoRequestSchema,
	feedQuerySchema,
	feedResponseSchema,
	videoResponseSchema,
} from "./videos";

const validRequest = { title: "My clip", sizeBytes: 1024, contentType: "video/mp4" };

describe("createVideoRequestSchema", () => {
	it("accepts a valid request and trims the title", () => {
		const parsed = createVideoRequestSchema.parse({ ...validRequest, title: "  My clip  " });
		expect(parsed).toEqual(validRequest);
	});

	it("accepts the size limits exactly", () => {
		expect(createVideoRequestSchema.safeParse({ ...validRequest, sizeBytes: 1 }).success).toBe(
			true,
		);
		expect(
			createVideoRequestSchema.safeParse({ ...validRequest, sizeBytes: MAX_UPLOAD_BYTES }).success,
		).toBe(true);
	});

	it.each([
		["an unknown key", { ...validRequest, ownerId: "someone" }],
		["a 101-character title", { ...validRequest, title: "x".repeat(101) }],
		["a title of only spaces", { ...validRequest, title: "   " }],
		["sizeBytes 0", { ...validRequest, sizeBytes: 0 }],
		["fractional sizeBytes", { ...validRequest, sizeBytes: 1.5 }],
		["sizeBytes over the cap", { ...validRequest, sizeBytes: MAX_UPLOAD_BYTES + 1 }],
		["sizeBytes as a string", { ...validRequest, sizeBytes: "1024" }],
		["a disallowed content type", { ...validRequest, contentType: "video/avi" }],
	])("rejects %s", (_name, body) => {
		expect(createVideoRequestSchema.safeParse(body).success).toBe(false);
	});
});

describe("feedQuerySchema", () => {
	it("defaults the limit", () => {
		expect(feedQuerySchema.parse({})).toEqual({ limit: FEED_DEFAULT_LIMIT });
	});

	it("coerces a query-string limit and keeps the cursor", () => {
		expect(feedQuerySchema.parse({ limit: "10", cursor: "abc" })).toEqual({
			limit: 10,
			cursor: "abc",
		});
	});

	it.each(["0", "51", "abc", "2.5"])("rejects limit=%s", (limit) => {
		expect(feedQuerySchema.safeParse({ limit }).success).toBe(false);
	});

	it("rejects an empty cursor", () => {
		expect(feedQuerySchema.safeParse({ cursor: "" }).success).toBe(false);
	});
});

const base = {
	id: "0190a3c4-7b2e-7c1d-9f00-1a2b3c4d5e6f",
	title: "My clip",
	createdAt: "2026-12-23T12:00:00.000Z",
};
const ready = {
	...base,
	status: "READY",
	playbackUrl: "https://cdn.example.com/hls/0190a3c4-7b2e-7c1d-9f00-1a2b3c4d5e6f/master.m3u8",
	durationMs: 2_000,
	readyAt: "2026-12-23T12:01:00.000Z",
};

describe("videoResponseSchema", () => {
	it.each(["PENDING_UPLOAD", "PROCESSING", "FAILED"])("accepts a %s video", (status) => {
		expect(videoResponseSchema.parse({ ...base, status })).toEqual({ ...base, status });
	});

	it("accepts a READY video with its playback fields", () => {
		expect(videoResponseSchema.parse(ready)).toEqual(ready);
	});

	it("rejects a READY video without a playbackUrl", () => {
		const { playbackUrl: _, ...withoutUrl } = ready;
		expect(videoResponseSchema.safeParse(withoutUrl).success).toBe(false);
	});

	it("drops a failure reason, so it can't reach a client through the schema", () => {
		const parsed = videoResponseSchema.parse({ ...base, status: "FAILED", failureReason: "x" });
		expect(parsed).not.toHaveProperty("failureReason");
	});
});

describe("feedResponseSchema", () => {
	it("accepts ready videos and a null cursor", () => {
		expect(feedResponseSchema.parse({ videos: [ready], nextCursor: null }).videos).toHaveLength(1);
	});

	it("rejects a video that isn't READY", () => {
		const page = { videos: [{ ...base, status: "PROCESSING" }], nextCursor: null };
		expect(feedResponseSchema.safeParse(page).success).toBe(false);
	});
});
