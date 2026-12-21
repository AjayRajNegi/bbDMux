import { allowedFrom, hlsMasterKey, VideoStatus } from "@bbdmux/shared";
import { z } from "zod";
import type { Db } from "./client";
import type { Prisma } from "./generated/prisma/client";
import {
	type ReadyVideo,
	type Rendition,
	renditionsSchema,
	toVideoIn,
	type VideoIn,
} from "./video-row";

/** Longest `failure_reason` stored, so a full ffmpeg stderr cannot bloat the row. */
export const MAX_FAILURE_REASON_LENGTH = 1_000;

/** What a finished transcode produced (TDD §8 step 7). */
export interface TranscodeOutput {
	durationMs: number;
	sourceWidth: number;
	sourceHeight: number;
	renditions: Rendition[];
}

export type StartProcessingResult =
	| { kind: "started"; video: VideoIn<typeof VideoStatus.PROCESSING> }
	| { kind: "already-ready" }
	| { kind: "not-found" }
	| { kind: "rejected"; status: VideoStatus };

export type MarkReadyResult =
	| { kind: "ready"; video: ReadyVideo }
	| { kind: "not-found" }
	| { kind: "rejected"; status: VideoStatus };

export type MarkFailedResult =
	| { kind: "failed"; video: VideoIn<typeof VideoStatus.FAILED> }
	| { kind: "not-found" }
	| { kind: "rejected"; status: VideoStatus };

const transcodeOutputSchema = z.object({
	durationMs: z.number().int().positive(),
	sourceWidth: z.number().int().positive(),
	sourceHeight: z.number().int().positive(),
	renditions: renditionsSchema,
});

/**
 * Moves a video to PROCESSING when its upload lands (TDD §8 step 2). Allowed from
 * PENDING_UPLOAD, so an S3 event that beats `/complete` still starts the job (ADR-1), and
 * from PROCESSING, so a redelivered message can start over.
 */
export async function startProcessing(db: Db, id: string): Promise<StartProcessingResult> {
	const result = await move(db, id, VideoStatus.PROCESSING, {});
	switch (result.kind) {
		case "moved":
			return { kind: "started", video: result.video };
		case "not-found":
			return result;
		case "rejected":
			// A duplicate event for a finished video: the worker acknowledges it and moves on.
			return result.status === VideoStatus.READY ? { kind: "already-ready" } : result;
	}
}

/**
 * Moves a PROCESSING video to READY with its transcode output (TDD §8 step 7). Invalid
 * output is a bug in the caller, so it throws before touching the database.
 */
export async function markReady(
	db: Db,
	id: string,
	output: TranscodeOutput,
): Promise<MarkReadyResult> {
	const parsed = transcodeOutputSchema.safeParse(output);
	if (!parsed.success) {
		throw new Error(`markReady(${id}): invalid transcode output`, { cause: parsed.error });
	}

	const result = await move(db, id, VideoStatus.READY, {
		...parsed.data,
		hlsMasterKey: hlsMasterKey(id),
		// App clock, like created_at and updated_at, which Prisma also fills in from Node.
		readyAt: new Date(),
	});
	return result.kind === "moved" ? { kind: "ready", video: result.video } : result;
}

/** Moves a PROCESSING video to FAILED. `reason` is cut to MAX_FAILURE_REASON_LENGTH. */
export async function markFailed(db: Db, id: string, reason: string): Promise<MarkFailedResult> {
	const result = await move(db, id, VideoStatus.FAILED, {
		failureReason: reason.slice(0, MAX_FAILURE_REASON_LENGTH),
	});
	return result.kind === "moved" ? { kind: "failed", video: result.video } : result;
}

type MoveResult<S extends VideoStatus> =
	| { kind: "moved"; video: VideoIn<S> }
	| { kind: "not-found" }
	| { kind: "rejected"; status: VideoStatus };

/**
 * One atomic `UPDATE videos SET ... WHERE id = $1 AND status IN (allowedFrom(to))`.
 * Postgres re-checks the WHERE after waiting on a concurrent writer's row lock, so of two
 * racing moves only one can match. `updated_at` is bumped by Prisma's `@updatedAt`.
 */
async function move<S extends VideoStatus>(
	db: Db,
	id: string,
	to: S,
	data: Prisma.VideoUpdateManyMutationInput,
): Promise<MoveResult<S>> {
	const rows = await db.video.updateManyAndReturn({
		where: { id, status: { in: [...allowedFrom(to)] } },
		data: { ...data, status: to },
	});
	const row = rows[0];
	if (row !== undefined) {
		return { kind: "moved", video: toVideoIn(row, to) };
	}

	// Only for reporting why nothing matched. Another writer may change the status between
	// the update and this read, but what we report is still a real, recent status, and the
	// update itself was atomic.
	const current = await db.video.findUnique({ where: { id }, select: { status: true } });
	return current === null ? { kind: "not-found" } : { kind: "rejected", status: current.status };
}
