import { z } from "zod";
import { ALLOWED_CONTENT_TYPES } from "../content-types";
import { isVideoId } from "../keys";
import {
	FEED_DEFAULT_LIMIT,
	FEED_MAX_LIMIT,
	MAX_PARTS,
	MAX_UPLOAD_BYTES,
	TITLE_MAX_LENGTH,
	TITLE_MIN_LENGTH,
} from "../limits";
import { VideoStatus } from "../video-status";

/** Path params of `/v1/videos/:id` routes. */
export const videoIdParamsSchema = z.object({
	id: z.string().refine(isVideoId, "Must be a video ID (UUID)"),
});

export type VideoIdParams = z.infer<typeof videoIdParamsSchema>;

/** `POST /v1/videos` body (TDD §6). Strict, like every body schema (Task 3.2). */
export const createVideoRequestSchema = z.strictObject({
	// Trimmed first, so a title of only spaces counts as empty; the trimmed value is stored.
	title: z.string().trim().min(TITLE_MIN_LENGTH).max(TITLE_MAX_LENGTH),
	sizeBytes: z.number().int().min(1).max(MAX_UPLOAD_BYTES),
	contentType: z.enum(ALLOWED_CONTENT_TYPES),
});

export type CreateVideoRequest = z.infer<typeof createVideoRequestSchema>;

/** `POST /v1/videos` response: one presigned `PUT` URL per part, in part order. */
export const createVideoResponseSchema = z.object({
	videoId: z.uuid(),
	partSize: z.number().int().positive(),
	parts: z
		.array(z.object({ partNumber: z.number().int().min(1), url: z.url() }))
		.min(1)
		.max(MAX_PARTS),
});

export type CreateVideoResponse = z.infer<typeof createVideoResponseSchema>;

// What every status shows. Owner, upload and storage fields stay server-side, and so does
// a FAILED video's reason: it is raw worker output, not a message for the public.
const videoBase = {
	id: z.uuid(),
	title: z.string(),
	// ISO-8601 over the wire, like `meResponseSchema`; `new Date(createdAt)` restores it.
	createdAt: z.iso.datetime(),
};

export const readyVideoResponseSchema = z.object({
	...videoBase,
	status: z.literal(VideoStatus.READY),
	playbackUrl: z.url(),
	durationMs: z.number().int().positive(),
	readyAt: z.iso.datetime(),
});

export type ReadyVideoResponse = z.infer<typeof readyVideoResponseSchema>;

/** `GET /v1/videos/:id` (TDD §6). Only `READY` carries playback fields. */
export const videoResponseSchema = z.discriminatedUnion("status", [
	z.object({ ...videoBase, status: z.literal(VideoStatus.PENDING_UPLOAD) }),
	z.object({ ...videoBase, status: z.literal(VideoStatus.PROCESSING) }),
	readyVideoResponseSchema,
	z.object({ ...videoBase, status: z.literal(VideoStatus.FAILED) }),
]);

export type VideoResponse = z.infer<typeof videoResponseSchema>;

/**
 * `GET /v1/videos` query. Not strict, unlike bodies: an extra query parameter, such as a
 * cache buster, is harmless. `cursor` is opaque to clients (Task 4.6).
 */
export const feedQuerySchema = z.object({
	limit: z.coerce.number().int().min(1).max(FEED_MAX_LIMIT).default(FEED_DEFAULT_LIMIT),
	cursor: z.string().min(1).optional(),
});

export type FeedQuery = z.infer<typeof feedQuerySchema>;

/** `GET /v1/videos` response: ready videos, newest first; `nextCursor` is null on the last page. */
export const feedResponseSchema = z.object({
	videos: z.array(readyVideoResponseSchema),
	nextCursor: z.string().min(1).nullable(),
});

export type FeedResponse = z.infer<typeof feedResponseSchema>;
