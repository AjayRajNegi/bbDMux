import {
	createVideo,
	type Db,
	type FeedCursor,
	findVideoById,
	listReadyVideos,
	markUploadCompleted,
	type Video,
} from "@bbdmux/db";
import {
	type CreateVideoResponse,
	createVideoRequestSchema,
	type FeedResponse,
	feedQuerySchema,
	newVideoId,
	PART_SIZE_BYTES,
	planParts,
	rawSourceKey,
	type VideoResponse,
	videoIdParamsSchema,
} from "@bbdmux/shared";
import type { Logger } from "@bbdmux/shared/node";
import { Router } from "express";
import { AppError } from "../errors";
import { decodeCursor, encodeCursor } from "../feed-cursor";
import { requireUser, type SignedIn } from "../middleware/current-user";
import { uploadRateLimit } from "../middleware/rate-limit";
import { oneAtATime } from "../one-at-a-time";
import type { RawUploads } from "../storage/raw-uploads";
import { checkUploadedParts } from "../upload-parts";
import { parseBody, parseParams, parseQuery } from "../validation";
import { toReadyVideoResponse, toVideoResponse } from "../video-response";

export function videoRoutes(deps: {
	signedIn: SignedIn;
	db: Db;
	rawUploads: RawUploads;
	cdnBaseUrl: string;
	logger: Logger;
}): Router {
	const { signedIn, db, rawUploads, cdnBaseUrl } = deps;
	const router = Router();

	/**
	 * `POST /v1/videos`: creates a `PENDING_UPLOAD` video and returns one presigned URL per
	 * part, so the browser uploads straight to S3. S3 comes before the insert, so a failed
	 * S3 call leaves no row behind (TDD §4).
	 */
	router.post("/videos", ...signedIn(uploadRateLimit(deps.logger)), async (req, res) => {
		const user = requireUser(req);
		const { title, sizeBytes, contentType } = parseBody(createVideoRequestSchema, req);
		const id = newVideoId();
		const key = rawSourceKey(id);

		const uploadId = await rawUploads.start(key, contentType);
		try {
			await createVideo(db, { id, ownerId: user.id, title, contentType, sizeBytes, uploadId });
		} catch (error) {
			// Without a row nobody can complete this upload, so stop it now rather than leave
			// it to the 1-day lifecycle rule. The insert error is the one that matters.
			await rawUploads.abort(key, uploadId).catch((abortError: unknown) => {
				req.log.error(
					{ err: abortError, videoId: id, uploadId },
					"could not abort the upload after the insert failed",
				);
			});
			throw error;
		}

		// Local signing, no network: presigning every part now is cheaper than an extra
		// endpoint. The URLs are bearer credentials, so they are never logged.
		const parts = await Promise.all(
			planParts(sizeBytes).map(async (part) => ({
				partNumber: part.partNumber,
				url: await rawUploads.presignPart({ key, uploadId, ...part }),
			})),
		);
		const body: CreateVideoResponse = { videoId: id, partSize: PART_SIZE_BYTES, parts };
		res.status(201).json(body);
	});

	/**
	 * `GET /v1/videos`: public feed of READY videos, newest first. Keyset pagination: the
	 * cursor is the last video of the previous page, so videos created meanwhile don't
	 * shift the next page. No COUNT: `listReadyVideos` reads one extra row instead.
	 */
	router.get("/videos", async (req, res) => {
		const { limit, cursor } = parseQuery(feedQuerySchema, req);
		const page = await listReadyVideos(db, { limit, after: parseCursor(cursor) });
		const body: FeedResponse = {
			videos: page.videos.map((video) => toReadyVideoResponse(video, cdnBaseUrl)),
			nextCursor: page.next === null ? null : encodeCursor(page.next),
		};
		res.json(body);
	});

	/**
	 * `GET /v1/videos/:id`: public, so the uploader can poll and anyone with the link can
	 * watch. A video that isn't READY shows only its title and status, and its ID is an
	 * unguessable UUIDv7. Only the per-IP limit applies.
	 */
	router.get("/videos/:id", async (req, res) => {
		const { id } = parseParams(videoIdParamsSchema, req);
		const video = await findVideoById(db, id);
		if (video === null) {
			throw new AppError("NOT_FOUND", "Video not found");
		}
		const body: VideoResponse = toVideoResponse(video, cdnBaseUrl);
		res.json(body);
	});

	// Concurrent `/complete` calls for one video run in turn, so the second sees the first's
	// `markUploadCompleted` and answers 202 without calling S3 again.
	const perVideo = oneAtATime();

	/**
	 * `POST /v1/videos/:id/complete`: turns the uploaded parts into `raw/<id>/source`, whose
	 * S3 event starts processing (TDD ADR-1). Safe to retry: once done, it answers 202 again.
	 */
	router.post("/videos/:id/complete", ...signedIn(), async (req, res) => {
		const user = requireUser(req);
		const { id } = parseParams(videoIdParamsSchema, req);

		const video = await perVideo(id, async () => {
			const found = await findVideoById(db, id);
			if (found === null) {
				throw new AppError("NOT_FOUND", "Video not found");
			}
			// Not 404: `GET /v1/videos/:id` already shows that the video exists.
			if (found.ownerId !== user.id) {
				throw new AppError("FORBIDDEN", "Only the uploader can complete this upload");
			}
			return finishUpload(found);
		});

		const body: VideoResponse = toVideoResponse(video, cdnBaseUrl);
		res.status(202).json(body);
	});

	/** Completes the upload unless it already was. Returns the video to show the client. */
	async function finishUpload(video: Video): Promise<Video> {
		const uploadId = pendingUploadId(video);
		if (uploadId === null) {
			return video;
		}

		const listed = await rawUploads.listParts(video.sourceKey, uploadId);
		if (listed.kind === "no-such-upload") {
			return completedElsewhere(video.id);
		}
		const check = checkUploadedParts(video.sizeBytes, listed.parts);
		if (check.kind === "incomplete") {
			// 409, not 400: the request is fine, the upload isn't. Upload the parts and retry.
			throw new AppError("CONFLICT", "Some parts are missing or the wrong size", check.problems);
		}

		const completed = await rawUploads.complete(video.sourceKey, uploadId, check.parts);
		if (completed.kind === "no-such-upload") {
			return completedElsewhere(video.id);
		}
		await markUploadCompleted(db, { id: video.id, uploadId });
		return video;
	}

	/**
	 * S3 no longer knows the upload. If the row now says it was completed (another request
	 * or the worker got there first), that is success. Otherwise it expired or was aborted.
	 */
	async function completedElsewhere(id: string): Promise<Video> {
		const video = await findVideoById(db, id);
		if (video !== null && pendingUploadId(video) === null) {
			return video;
		}
		throw new AppError("CONFLICT", "Upload expired or was aborted; create a new video");
	}

	return router;
}

/**
 * The upload still to complete, or null when there is none: `upload_id` is cleared on
 * completion, and any status past PENDING_UPLOAD means the worker already has the object.
 */
function pendingUploadId(video: Video): string | null {
	return video.status === "PENDING_UPLOAD" ? video.uploadId : null;
}

/** The page to start after: none without a cursor, 400 for one we didn't issue. */
function parseCursor(cursor: string | undefined): FeedCursor | null {
	if (cursor === undefined) {
		return null;
	}
	const decoded = decodeCursor(cursor);
	if (decoded === null) {
		throw new AppError("VALIDATION_FAILED", "Invalid query parameters", [
			{ path: "cursor", message: "Must be the nextCursor of a previous page" },
		]);
	}
	return decoded;
}
