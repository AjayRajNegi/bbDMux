import { createVideo, type Db, findVideoById } from "@bbdmux/db";
import {
	type CreateVideoResponse,
	createVideoRequestSchema,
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
import { requireUser, type SignedIn } from "../middleware/current-user";
import { uploadRateLimit } from "../middleware/rate-limit";
import type { RawUploads } from "../storage/raw-uploads";
import { parseBody, parseParams } from "../validation";
import { toVideoResponse } from "../video-response";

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

	return router;
}
