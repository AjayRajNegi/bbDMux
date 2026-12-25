import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "./client";
import { createTestDb, resetDb } from "./testing";
import { startProcessing } from "./transitions";
import { upsertUserByCognitoSub } from "./users";
import {
	createVideo,
	type FeedCursor,
	findVideoById,
	listReadyVideos,
	markUploadCompleted,
} from "./videos";

const db = createTestDb();
let ownerId: string;

beforeEach(async () => {
	await resetDb(db);
	const owner = await upsertUserByCognitoSub(db, {
		cognitoSub: "owner",
		email: "owner@example.com",
		displayName: null,
	});
	ownerId = owner.id;
});

afterAll(async () => {
	await closeDb(db);
});

function newVideoInput(id: string = randomUUID()) {
	return {
		id,
		ownerId,
		title: "A video",
		contentType: "video/mp4" as const,
		sizeBytes: 12_345_678,
		uploadId: "upload-1",
	};
}

/** Inserts a READY row directly; status transitions arrive in Task 2.5. */
async function insertReadyVideo(id: string, createdAt: Date): Promise<void> {
	await db.video.create({
		data: {
			...newVideoInput(id),
			sizeBytes: 1n,
			sourceKey: `raw/${id}/source`,
			status: "READY",
			hlsMasterKey: `hls/${id}/master.m3u8`,
			durationMs: 2_000,
			sourceWidth: 1280,
			sourceHeight: 720,
			renditions: [{ name: "240p", width: 426, height: 240, videoKbps: 400 }],
			readyAt: createdAt,
			createdAt,
		},
	});
}

describe("createVideo and findVideoById", () => {
	it("round-trips every field", async () => {
		const id = randomUUID();

		const created = await createVideo(db, newVideoInput(id));
		const found = await findVideoById(db, id);

		expect(created).toEqual({
			...newVideoInput(id),
			status: "PENDING_UPLOAD",
			sourceKey: `raw/${id}/source`,
			createdAt: expect.any(Date),
			updatedAt: expect.any(Date),
		});
		expect(found).toEqual(created);
		expect(typeof found?.sizeBytes).toBe("number");
	});

	it("keeps createdAt to the millisecond", async () => {
		const id = randomUUID();
		const created = await createVideo(db, newVideoInput(id));

		const rows = await db.$queryRaw`
			SELECT (extract(epoch FROM created_at) * 1000)::bigint AS ms FROM videos WHERE id = ${id}::uuid`;

		expect(rows).toEqual([{ ms: BigInt(created.createdAt.getTime()) }]);
	});

	it("returns null for an unknown id", async () => {
		expect(await findVideoById(db, randomUUID())).toBeNull();
	});

	it("rejects a video whose owner does not exist", async () => {
		await expect(createVideo(db, { ...newVideoInput(), ownerId: randomUUID() })).rejects.toThrow();
		expect(await db.video.count()).toBe(0);
	});
});

describe("listReadyVideos", () => {
	it("excludes videos that are not READY", async () => {
		await createVideo(db, newVideoInput());
		const readyId = randomUUID();
		await insertReadyVideo(readyId, new Date());

		const page = await listReadyVideos(db, { limit: 10, after: null });

		expect(page.videos.map((video) => video.id)).toEqual([readyId]);
		expect(page.next).toBeNull();
	});

	it("walks every READY video exactly once, newest first, with id breaking ties", async () => {
		const older = new Date("2026-12-01T00:00:00.000Z");
		const tied = new Date("2026-12-02T00:00:00.000Z");
		const newest = new Date("2026-12-03T00:00:00.000Z");
		// Three videos share `tied`, so pages must split inside the tie.
		const tiedIds = [randomUUID(), randomUUID(), randomUUID()].sort();
		const olderId = randomUUID();
		const newestId = randomUUID();
		await insertReadyVideo(olderId, older);
		for (const id of tiedIds) {
			await insertReadyVideo(id, tied);
		}
		await insertReadyVideo(newestId, newest);

		const seen: string[] = [];
		let after: FeedCursor | null = null;
		for (let pages = 0; pages < 10; pages++) {
			const page = await listReadyVideos(db, { limit: 2, after });
			seen.push(...page.videos.map((video) => video.id));
			after = page.next;
			if (after === null) {
				break;
			}
		}

		expect(seen).toEqual([newestId, ...tiedIds, olderId]);
	});

	it("returns null next when the last page is exactly full", async () => {
		await insertReadyVideo(randomUUID(), new Date("2026-12-01T00:00:00.000Z"));
		await insertReadyVideo(randomUUID(), new Date("2026-12-02T00:00:00.000Z"));

		const page = await listReadyVideos(db, { limit: 2, after: null });

		expect(page.videos).toHaveLength(2);
		expect(page.next).toBeNull();
	});
});

describe("markUploadCompleted", () => {
	it("clears upload_id once, and leaves status alone", async () => {
		const { id } = await createVideo(db, newVideoInput());

		const first = await markUploadCompleted(db, { id, uploadId: "upload-1" });
		const second = await markUploadCompleted(db, { id, uploadId: "upload-1" });

		expect(first).toEqual({ kind: "completed" });
		expect(second).toEqual({ kind: "already-completed" });
		expect(await findVideoById(db, id)).toMatchObject({ status: "PENDING_UPLOAD", uploadId: null });
	});

	it("changes nothing for another upload ID", async () => {
		const { id } = await createVideo(db, newVideoInput());

		const result = await markUploadCompleted(db, { id, uploadId: "upload-2" });

		expect(result).toEqual({ kind: "already-completed" });
		expect(await findVideoById(db, id)).toMatchObject({ uploadId: "upload-1" });
	});

	it("keeps the worker's PROCESSING status when the S3 event won the race", async () => {
		const { id } = await createVideo(db, newVideoInput());
		await startProcessing(db, id);

		const result = await markUploadCompleted(db, { id, uploadId: "upload-1" });

		expect(result).toEqual({ kind: "completed" });
		expect(await findVideoById(db, id)).toMatchObject({ status: "PROCESSING", uploadId: null });
	});
});
