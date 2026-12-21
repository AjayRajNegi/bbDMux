import {
	ALLOWED_CONTENT_TYPES,
	type AllowedContentType,
	LADDER,
	type LadderRungName,
	type VideoStatus,
} from "@bbdmux/shared";
import { z } from "zod";
import type { Video as VideoRow } from "./generated/prisma/client";

/** One HLS rendition, as the worker stores it in the `renditions` column (TDD §7). */
export interface Rendition {
	name: LadderRungName;
	width: number;
	height: number;
	videoKbps: number;
}

interface VideoBase {
	id: string;
	ownerId: string;
	title: string;
	contentType: AllowedContentType;
	sizeBytes: number;
	sourceKey: string;
	uploadId: string | null;
	createdAt: Date;
	updatedAt: Date;
}

/** A playable video: the only state the feed returns. */
export type ReadyVideo = VideoBase & {
	status: typeof VideoStatus.READY;
	hlsMasterKey: string;
	durationMs: number;
	sourceWidth: number;
	sourceHeight: number;
	renditions: Rendition[];
	readyAt: Date;
};

/** A video in one of its states. Each state carries exactly the fields it guarantees. */
export type Video =
	| (VideoBase & { status: typeof VideoStatus.PENDING_UPLOAD })
	| (VideoBase & { status: typeof VideoStatus.PROCESSING })
	| ReadyVideo
	| (VideoBase & { status: typeof VideoStatus.FAILED; failureReason: string });

/** The `Video` variant for one status, e.g. `VideoIn<"READY">` is `ReadyVideo`. */
export type VideoIn<S extends VideoStatus> = Extract<Video, { status: S }>;

const contentTypeSchema = z.enum(ALLOWED_CONTENT_TYPES);

// A READY video always has at least the lowest rung (see LADDER).
export const renditionsSchema = z
	.array(
		z.object({
			name: z.literal(LADDER.map((rung) => rung.name)),
			width: z.number().int().positive(),
			height: z.number().int().positive(),
			videoKbps: z.number().int().positive(),
		}),
	)
	.min(1);

/**
 * Turns a database row into a `Video`, validating everything the database cannot enforce.
 * This is the only code that sees both shapes. A row that breaks an invariant is a bug or
 * corrupt data, so it throws an error naming the video and the invariant.
 */
export function toVideo(row: VideoRow): Video {
	const base: VideoBase = {
		id: row.id,
		ownerId: row.ownerId,
		title: row.title,
		contentType: parseContentType(row),
		sizeBytes: toSafeInteger(row),
		sourceKey: row.sourceKey,
		uploadId: row.uploadId,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
	};

	switch (row.status) {
		case "PENDING_UPLOAD":
			return { ...base, status: row.status };
		case "PROCESSING":
			return { ...base, status: row.status };
		case "READY":
			return {
				...base,
				status: row.status,
				hlsMasterKey: required(row, "hls_master_key", row.hlsMasterKey),
				durationMs: required(row, "duration_ms", row.durationMs),
				sourceWidth: required(row, "source_width", row.sourceWidth),
				sourceHeight: required(row, "source_height", row.sourceHeight),
				renditions: parseRenditions(row, required(row, "renditions", row.renditions)),
				readyAt: required(row, "ready_at", row.readyAt),
			};
		case "FAILED":
			return {
				...base,
				status: row.status,
				failureReason: required(row, "failure_reason", row.failureReason),
			};
	}
}

/**
 * `toVideo`, for a row the caller knows must be in `status` (a feed query, or the row an
 * update just wrote). Any other status is a bug, so it throws.
 */
export function toVideoIn<S extends VideoStatus>(row: VideoRow, status: S): VideoIn<S> {
	const video = toVideo(row);
	if (!hasStatus(video, status)) {
		throw invalidRow(row, `expected status ${status}`);
	}
	return video;
}

function hasStatus<S extends VideoStatus>(video: Video, status: S): video is VideoIn<S> {
	return video.status === status;
}

function required<T>(row: VideoRow, column: string, value: T | null): T {
	if (value === null) {
		throw invalidRow(row, `${row.status} row has no ${column}`);
	}
	return value;
}

function parseContentType(row: VideoRow): AllowedContentType {
	const result = contentTypeSchema.safeParse(row.contentType);
	if (!result.success) {
		throw invalidRow(row, `content_type "${row.contentType}" is not an allowed type`);
	}
	return result.data;
}

/** `bigint` → `number`. Safe up to 2^53 - 1 bytes, far above any upload we accept. */
function toSafeInteger(row: VideoRow): number {
	const size = Number(row.sizeBytes);
	if (!Number.isSafeInteger(size)) {
		throw invalidRow(row, `size_bytes ${String(row.sizeBytes)} is not a safe integer`);
	}
	return size;
}

function parseRenditions(row: VideoRow, json: unknown): Rendition[] {
	const result = renditionsSchema.safeParse(json);
	if (!result.success) {
		throw invalidRow(row, "renditions do not match the expected shape", result.error);
	}
	return result.data;
}

function invalidRow(row: VideoRow, invariant: string, cause?: unknown): Error {
	return new Error(`Video ${row.id}: ${invariant}`, { cause });
}
