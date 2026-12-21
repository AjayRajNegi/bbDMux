import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "./client";
import { createTestDb, resetDb } from "./testing";
import { MAX_FAILURE_REASON_LENGTH, markFailed, markReady, startProcessing } from "./transitions";
import { upsertUserByCognitoSub } from "./users";
import { createVideo, findVideoById } from "./videos";

const db = createTestDb();
let ownerId: string;

const OUTPUT = {
	durationMs: 2_000,
	sourceWidth: 1280,
	sourceHeight: 720,
	renditions: [
		{ name: "240p" as const, width: 426, height: 240, videoKbps: 400 },
		{ name: "720p" as const, width: 1280, height: 720, videoKbps: 2800 },
	],
};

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

async function newVideo(): Promise<string> {
	const id = randomUUID();
	await createVideo(db, {
		id,
		ownerId,
		title: "A video",
		contentType: "video/mp4",
		sizeBytes: 1_000,
		uploadId: "upload-1",
	});
	return id;
}

async function processingVideo(): Promise<string> {
	const id = await newVideo();
	await startProcessing(db, id);
	return id;
}

/** Every column as Postgres stores it, to prove a rejected transition changed nothing. */
async function rawRow(id: string): Promise<unknown> {
	return db.$queryRaw`SELECT to_jsonb(v) AS row FROM videos v WHERE id = ${id}::uuid`;
}

describe("happy path", () => {
	it("goes PENDING_UPLOAD → PROCESSING → READY with every READY field", async () => {
		const id = await newVideo();

		const started = await startProcessing(db, id);
		expect(started).toMatchObject({ kind: "started", video: { id, status: "PROCESSING" } });

		const ready = await markReady(db, id, OUTPUT);
		expect(ready).toEqual({
			kind: "ready",
			video: expect.objectContaining({
				id,
				status: "READY",
				hlsMasterKey: `hls/${id}/master.m3u8`,
				...OUTPUT,
				readyAt: expect.any(Date),
			}),
		});
		expect(await findVideoById(db, id)).toEqual(ready.kind === "ready" ? ready.video : null);
	});

	it("bumps updated_at on every transition", async () => {
		const id = await newVideo();
		const created = await findVideoById(db, id);

		const started = await startProcessing(db, id);
		const ready = await markReady(db, id, OUTPUT);

		if (created === null || started.kind !== "started" || ready.kind !== "ready") {
			throw new Error("setup failed");
		}
		expect(started.video.updatedAt.getTime()).toBeGreaterThan(created.updatedAt.getTime());
		expect(ready.video.updatedAt.getTime()).toBeGreaterThan(started.video.updatedAt.getTime());
	});

	it("marks a PROCESSING video FAILED with its reason", async () => {
		const id = await processingVideo();

		const failed = await markFailed(db, id, "unplayable");

		expect(failed).toMatchObject({
			kind: "failed",
			video: { id, status: "FAILED", failureReason: "unplayable" },
		});
	});

	it("cuts a long failure reason to the maximum length", async () => {
		const id = await processingVideo();

		const failed = await markFailed(db, id, "x".repeat(MAX_FAILURE_REASON_LENGTH + 500));

		expect(failed.kind === "failed" && failed.video.failureReason.length).toBe(
			MAX_FAILURE_REASON_LENGTH,
		);
	});
});

describe("duplicate events", () => {
	it("starts processing again when the event is redelivered during processing", async () => {
		const id = await newVideo();

		const first = await startProcessing(db, id);
		const second = await startProcessing(db, id);

		expect(first.kind).toBe("started");
		expect(second.kind).toBe("started");
	});

	it("reports already-ready after READY and leaves the row unchanged", async () => {
		const id = await processingVideo();
		await markReady(db, id, OUTPUT);
		const before = await rawRow(id);

		const result = await startProcessing(db, id);

		expect(result).toEqual({ kind: "already-ready" });
		expect(await rawRow(id)).toEqual(before);
	});
});

describe("rejected transitions", () => {
	it("rejects markReady and markFailed on a PENDING_UPLOAD video", async () => {
		const id = await newVideo();
		const before = await rawRow(id);

		expect(await markReady(db, id, OUTPUT)).toEqual({
			kind: "rejected",
			status: "PENDING_UPLOAD",
		});
		expect(await markFailed(db, id, "boom")).toEqual({
			kind: "rejected",
			status: "PENDING_UPLOAD",
		});
		expect(await rawRow(id)).toEqual(before);
	});

	it("never moves READY backwards", async () => {
		const id = await processingVideo();
		await markReady(db, id, OUTPUT);
		const before = await rawRow(id);

		expect(await markFailed(db, id, "late failure")).toEqual({ kind: "rejected", status: "READY" });
		expect(await startProcessing(db, id)).toEqual({ kind: "already-ready" });
		expect(await markReady(db, id, OUTPUT)).toEqual({ kind: "rejected", status: "READY" });
		expect(await rawRow(id)).toEqual(before);
	});

	it("treats FAILED as terminal", async () => {
		const id = await processingVideo();
		await markFailed(db, id, "unplayable");
		const before = await rawRow(id);

		expect(await startProcessing(db, id)).toEqual({ kind: "rejected", status: "FAILED" });
		expect(await markReady(db, id, OUTPUT)).toEqual({ kind: "rejected", status: "FAILED" });
		expect(await rawRow(id)).toEqual(before);
	});

	it("returns not-found for an unknown id from all three", async () => {
		const id = randomUUID();

		expect(await startProcessing(db, id)).toEqual({ kind: "not-found" });
		expect(await markReady(db, id, OUTPUT)).toEqual({ kind: "not-found" });
		expect(await markFailed(db, id, "boom")).toEqual({ kind: "not-found" });
	});
});

describe("races", () => {
	it("lets exactly one of markReady and markFailed win", async () => {
		const id = await processingVideo();

		const [ready, failed] = await Promise.all([
			markReady(db, id, OUTPUT),
			markFailed(db, id, "unplayable"),
		]);

		const winners = [ready, failed].filter((r) => r.kind === "ready" || r.kind === "failed");
		const losers = [ready, failed].filter((r) => r.kind === "rejected");
		expect(winners).toHaveLength(1);
		expect(losers).toHaveLength(1);

		const winner = winners[0];
		const final = await findVideoById(db, id);
		expect(winner && "video" in winner ? winner.video : undefined).toEqual(final);
		expect(losers[0]).toEqual({ kind: "rejected", status: final?.status });
	});
});
