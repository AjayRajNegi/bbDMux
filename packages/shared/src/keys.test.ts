import { describe, expect, it } from "vitest";
import {
	hlsMasterKey,
	hlsPrefix,
	hlsVariantPlaylistKey,
	parseVideoIdFromRawKey,
	rawSourceKey,
} from "./keys";

const VIDEO_ID = "0190a3c4-7b2e-7c1d-9f00-1a2b3c4d5e6f";

describe("parseVideoIdFromRawKey", () => {
	it("returns the video ID from a raw source key", () => {
		expect(parseVideoIdFromRawKey(`raw/${VIDEO_ID}/source`)).toBe(VIDEO_ID);
	});

	it("accepts an upper-case UUID and returns it unchanged", () => {
		const upper = VIDEO_ID.toUpperCase();
		expect(parseVideoIdFromRawKey(`raw/${upper}/source`)).toBe(upper);
	});

	it.each([
		["a wrong prefix", `hls/${VIDEO_ID}/source`],
		["a non-UUID middle segment", "raw/not-a-uuid/source"],
		["a wrong final segment", `raw/${VIDEO_ID}/master.m3u8`],
		["an extra leading segment", `x/raw/${VIDEO_ID}/source`],
		["an extra trailing segment", `raw/${VIDEO_ID}/source/extra`],
		["an extra middle segment", `raw/${VIDEO_ID}/extra/source`],
		["an empty string", ""],
	])("returns null for %s", (_case, key) => {
		expect(parseVideoIdFromRawKey(key)).toBeNull();
	});
});

// Layout from TDD §9 (docs/architecture.md).
describe("key builders", () => {
	it("builds the raw source key", () => {
		expect(rawSourceKey(VIDEO_ID)).toBe(`raw/${VIDEO_ID}/source`);
	});

	it("round-trips a raw source key through the parser", () => {
		expect(parseVideoIdFromRawKey(rawSourceKey(VIDEO_ID))).toBe(VIDEO_ID);
	});

	it("builds the HLS prefix with a trailing slash", () => {
		expect(hlsPrefix(VIDEO_ID)).toBe(`hls/${VIDEO_ID}/`);
	});

	it("builds the HLS master playlist key", () => {
		expect(hlsMasterKey(VIDEO_ID)).toBe(`hls/${VIDEO_ID}/master.m3u8`);
	});

	it("builds a variant playlist key per rung", () => {
		expect(hlsVariantPlaylistKey(VIDEO_ID, "720p")).toBe(`hls/${VIDEO_ID}/720p/index.m3u8`);
	});
});
