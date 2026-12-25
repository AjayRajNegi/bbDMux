import type { Video } from "@bbdmux/db";
import { videoResponseSchema } from "@bbdmux/shared";
import { describe, expect, it } from "vitest";
import { toVideoResponse } from "./video-response";

const ID = "0190a3c4-7b2e-7c1d-9f00-1a2b3c4d5e6f";
const CDN = "https://cdn.example.com";

const base = {
	id: ID,
	ownerId: "0190a3c4-0000-7000-8000-000000000001",
	title: "My clip",
	contentType: "video/mp4",
	sizeBytes: 1_024,
	sourceKey: `raw/${ID}/source`,
	uploadId: "upload-1",
	createdAt: new Date("2026-12-23T12:00:00.000Z"),
	updatedAt: new Date("2026-12-23T12:00:30.000Z"),
} as const;

const common = { id: ID, title: "My clip", createdAt: "2026-12-23T12:00:00.000Z" };

const ready: Video = {
	...base,
	status: "READY",
	hlsMasterKey: `hls/${ID}/master.m3u8`,
	durationMs: 2_000,
	sourceWidth: 1280,
	sourceHeight: 720,
	renditions: [{ name: "240p", width: 426, height: 240, videoKbps: 400 }],
	readyAt: new Date("2026-12-23T12:01:00.000Z"),
};

describe("toVideoResponse", () => {
	it.each(["PENDING_UPLOAD", "PROCESSING"] as const)(
		"shows a %s video's common fields only",
		(status) => {
			const response = toVideoResponse({ ...base, status }, CDN);

			expect(response).toEqual({ ...common, status });
			expect(videoResponseSchema.parse(response)).toEqual(response);
		},
	);

	it("adds the playback fields for a READY video", () => {
		const response = toVideoResponse(ready, CDN);

		expect(response).toEqual({
			...common,
			status: "READY",
			playbackUrl: `${CDN}/hls/${ID}/master.m3u8`,
			durationMs: 2_000,
			readyAt: "2026-12-23T12:01:00.000Z",
		});
		expect(videoResponseSchema.parse(response)).toEqual(response);
	});

	it("never puts a FAILED video's reason in the JSON", () => {
		const reason = "ffmpeg: /tmp/work/source: Invalid data found";

		const json = JSON.stringify(
			toVideoResponse({ ...base, status: "FAILED", failureReason: reason }, CDN),
		);

		expect(JSON.parse(json)).toEqual({ ...common, status: "FAILED" });
		expect(json).not.toContain("ffmpeg");
	});

	it("never returns owner, upload or storage fields", () => {
		const json = JSON.stringify(toVideoResponse(ready, CDN));

		for (const field of [
			"ownerId",
			"uploadId",
			"sourceKey",
			"sizeBytes",
			"hlsMasterKey",
			"renditions",
		]) {
			expect(json).not.toContain(field);
		}
	});
});
