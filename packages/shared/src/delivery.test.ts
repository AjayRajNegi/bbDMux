import { describe, expect, it } from "vitest";
import { playbackUrl } from "./delivery";

const KEY = "hls/0190a3c4-7b2e-7c1d-9f00-1a2b3c4d5e6f/master.m3u8";

describe("playbackUrl", () => {
	it.each([
		["https://cdn.example.com", `https://cdn.example.com/${KEY}`],
		["https://cdn.example.com/", `https://cdn.example.com/${KEY}`],
		["https://cdn.example.com/media", `https://cdn.example.com/media/${KEY}`],
		["https://cdn.example.com/media/", `https://cdn.example.com/media/${KEY}`],
	])("joins %s and the key with one slash", (base, expected) => {
		expect(playbackUrl(base, KEY)).toBe(expected);
	});
});
