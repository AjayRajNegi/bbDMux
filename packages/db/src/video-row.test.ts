import { describe, expect, it } from "vitest";
import type { Video as VideoRow } from "./generated/prisma/client";
import { toVideo } from "./video-row";

const ID = "0190a3c4-7b2e-7c1d-9f00-1a2b3c4d5e6f";
const CREATED_AT = new Date("2026-12-21T10:00:00.123Z");
const READY_AT = new Date("2026-12-21T10:05:00.456Z");

const RENDITIONS = [
	{ name: "240p", width: 426, height: 240, videoKbps: 400 },
	{ name: "480p", width: 854, height: 480, videoKbps: 1200 },
];

function pendingRow(overrides: Partial<VideoRow> = {}): VideoRow {
	return {
		id: ID,
		ownerId: "0190a3c4-7b2e-7c1d-9f00-000000000001",
		title: "A video",
		status: "PENDING_UPLOAD",
		contentType: "video/mp4",
		sizeBytes: 1_048_576n,
		uploadId: "upload-1",
		sourceKey: `raw/${ID}/source`,
		hlsMasterKey: null,
		durationMs: null,
		sourceWidth: null,
		sourceHeight: null,
		renditions: null,
		failureReason: null,
		createdAt: CREATED_AT,
		updatedAt: CREATED_AT,
		readyAt: null,
		...overrides,
	};
}

function readyRow(overrides: Partial<VideoRow> = {}): VideoRow {
	return pendingRow({
		status: "READY",
		hlsMasterKey: `hls/${ID}/master.m3u8`,
		durationMs: 2_000,
		sourceWidth: 1280,
		sourceHeight: 720,
		renditions: RENDITIONS,
		readyAt: READY_AT,
		...overrides,
	});
}

const BASE = {
	id: ID,
	ownerId: "0190a3c4-7b2e-7c1d-9f00-000000000001",
	title: "A video",
	contentType: "video/mp4",
	sizeBytes: 1_048_576,
	uploadId: "upload-1",
	sourceKey: `raw/${ID}/source`,
	createdAt: CREATED_AT,
	updatedAt: CREATED_AT,
};

describe("toVideo", () => {
	it("maps a PENDING_UPLOAD row to the base fields only", () => {
		expect(toVideo(pendingRow())).toEqual({ ...BASE, status: "PENDING_UPLOAD" });
	});

	it("maps a PROCESSING row to the base fields only", () => {
		expect(toVideo(pendingRow({ status: "PROCESSING" }))).toEqual({
			...BASE,
			status: "PROCESSING",
		});
	});

	it("keeps a null uploadId", () => {
		expect(toVideo(pendingRow({ uploadId: null }))).toMatchObject({ uploadId: null });
	});

	it("maps a READY row with every READY field", () => {
		expect(toVideo(readyRow())).toEqual({
			...BASE,
			status: "READY",
			hlsMasterKey: `hls/${ID}/master.m3u8`,
			durationMs: 2_000,
			sourceWidth: 1280,
			sourceHeight: 720,
			renditions: RENDITIONS,
			readyAt: READY_AT,
		});
	});

	it("maps a FAILED row with its reason", () => {
		expect(toVideo(pendingRow({ status: "FAILED", failureReason: "unplayable" }))).toEqual({
			...BASE,
			status: "FAILED",
			failureReason: "unplayable",
		});
	});

	it.each([
		["hlsMasterKey", "hls_master_key"],
		["durationMs", "duration_ms"],
		["sourceWidth", "source_width"],
		["sourceHeight", "source_height"],
		["renditions", "renditions"],
		["readyAt", "ready_at"],
	] as const)("throws for a READY row without %s", (field, column) => {
		expect(() => toVideo(readyRow({ [field]: null }))).toThrow(
			`Video ${ID}: READY row has no ${column}`,
		);
	});

	it("throws for a FAILED row without a reason", () => {
		expect(() => toVideo(pendingRow({ status: "FAILED" }))).toThrow(
			`Video ${ID}: FAILED row has no failure_reason`,
		);
	});

	it.each([
		["not an array", { name: "240p" }],
		["empty", []],
		["an unknown rung", [{ ...RENDITIONS[0], name: "4k" }]],
		["a missing field", [{ name: "240p", width: 426, height: 240 }]],
		["a non-integer size", [{ ...RENDITIONS[0], width: 426.5 }]],
	])("throws for READY renditions that are %s", (_case, renditions) => {
		expect(() => toVideo(readyRow({ renditions }))).toThrow(
			`Video ${ID}: renditions do not match the expected shape`,
		);
	});

	it("throws for a content type that is not allowed", () => {
		expect(() => toVideo(pendingRow({ contentType: "video/x-msvideo" }))).toThrow(
			`Video ${ID}: content_type "video/x-msvideo" is not an allowed type`,
		);
	});

	it("converts the largest safe size to a number", () => {
		const max = BigInt(Number.MAX_SAFE_INTEGER);
		expect(toVideo(pendingRow({ sizeBytes: max })).sizeBytes).toBe(Number.MAX_SAFE_INTEGER);
	});

	it("throws for a size above Number.MAX_SAFE_INTEGER", () => {
		const tooBig = BigInt(Number.MAX_SAFE_INTEGER) + 1n;
		expect(() => toVideo(pendingRow({ sizeBytes: tooBig }))).toThrow(
			`Video ${ID}: size_bytes ${String(tooBig)} is not a safe integer`,
		);
	});
});
