import { type AllowedContentType, rawSourceKey, VideoStatus } from "@bbdmux/shared";
import type { Db } from "./client";
import { type ReadyVideo, toVideo, toVideoIn, type Video } from "./video-row";

export interface CreateVideoInput {
	id: string;
	ownerId: string;
	title: string;
	contentType: AllowedContentType;
	sizeBytes: number;
	/**
	 * Required: the API starts the S3 multipart upload before inserting the row, so a failed
	 * S3 call leaves no orphaned row (deviation from TDD §4, see docs/changes/02-data-layer/2.4-repositories.md).
	 */
	uploadId: string;
}

/** Position in the feed: the last video of the previous page. */
export interface FeedCursor {
	createdAt: Date;
	id: string;
}

export interface FeedPage {
	videos: ReadyVideo[];
	/** Where the next page starts, or `null` on the last page. */
	next: FeedCursor | null;
}

/** Inserts a `PENDING_UPLOAD` video. The source key is always derived from the id. */
export async function createVideo(db: Db, input: CreateVideoInput): Promise<Video> {
	const row = await db.video.create({
		data: {
			...input,
			sizeBytes: BigInt(input.sizeBytes),
			status: VideoStatus.PENDING_UPLOAD,
			sourceKey: rawSourceKey(input.id),
		},
	});
	return toVideo(row);
}

export type MarkUploadCompletedResult = { kind: "completed" } | { kind: "already-completed" };

/**
 * Records that the S3 upload `uploadId` was completed, by clearing `upload_id`: a NULL
 * `upload_id` is the database's record of a finished upload. The API can't check the
 * object itself (no read access to `raw/*`, TDD §10). Conditional on the current upload ID,
 * so a second call changes nothing. Leaves `status` alone: only the worker moves it, and
 * it may already have (the S3 event can beat this update).
 */
export async function markUploadCompleted(
	db: Db,
	{ id, uploadId }: { id: string; uploadId: string },
): Promise<MarkUploadCompletedResult> {
	const { count } = await db.video.updateMany({
		where: { id, uploadId },
		data: { uploadId: null },
	});
	return count === 1 ? { kind: "completed" } : { kind: "already-completed" };
}

export async function findVideoById(db: Db, id: string): Promise<Video | null> {
	const row = await db.video.findUnique({ where: { id } });
	return row === null ? null : toVideo(row);
}

/**
 * One page of READY videos, newest first. `limit` must already be a validated positive
 * integer. Filter and order match `videos_feed_idx (status, created_at DESC, id)`, so
 * Postgres reads the index in order instead of sorting the table; `id` ascending breaks
 * ties between videos created in the same millisecond.
 */
export async function listReadyVideos(
	db: Db,
	{ limit, after }: { limit: number; after: FeedCursor | null },
): Promise<FeedPage> {
	const rows = await db.video.findMany({
		where: {
			status: VideoStatus.READY,
			...(after === null ? {} : afterCursor(after)),
		},
		orderBy: [{ createdAt: "desc" }, { id: "asc" }],
		// One extra row tells us whether another page exists, without a COUNT.
		take: limit + 1,
	});

	const videos = rows.slice(0, limit).map((row) => toVideoIn(row, VideoStatus.READY));
	const last = videos.at(-1);
	const next = rows.length > limit && last ? { createdAt: last.createdAt, id: last.id } : null;
	return { videos, next };
}

/**
 * Rows after `cursor` in feed order: older, or the same instant with a larger id.
 * `createdAt <= cursor` is implied by the OR, but stating it lets Postgres start the index
 * scan at the cursor instead of reading and discarding every earlier row.
 */
function afterCursor(cursor: FeedCursor) {
	return {
		createdAt: { lte: cursor.createdAt },
		OR: [
			{ createdAt: { lt: cursor.createdAt } },
			{ createdAt: cursor.createdAt, id: { gt: cursor.id } },
		],
	};
}
