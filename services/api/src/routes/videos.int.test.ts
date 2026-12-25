import {
	closeDb,
	createVideo as insertVideo,
	markReady,
	startProcessing,
	upsertUserByCognitoSub,
} from "@bbdmux/db";
import { createTestDb, resetDb } from "@bbdmux/db/testing";
import {
	apiErrorResponseSchema,
	createVideoResponseSchema,
	feedResponseSchema,
	MAX_UPLOAD_BYTES,
	MIB,
	newVideoId,
	PART_SIZE_BYTES,
	planParts,
	videoResponseSchema,
} from "@bbdmux/shared";
import { createLogger } from "@bbdmux/shared/node";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { createIdTokenVerifier, type IdTokenVerifier } from "../middleware/auth";
import type { RawUploads } from "../storage/raw-uploads";
import { startServer, type TestServer } from "../testing/http";
import { createFakeRawUploads, type FakeRawUploads } from "../testing/raw-uploads";
import { createTestIssuer, TEST_CLIENT_ID, TEST_USER_POOL_ID } from "../testing/tokens";

const db = createTestDb();
const issuer = createTestIssuer();
const logger = createLogger("api-test", "silent");
// With a path, to prove the join keeps it.
const CDN_BASE_URL = "https://cdn.example.com/media";
let verifier: IdTokenVerifier;

// One server per test, so each gets a fresh fake and fresh rate-limit budgets.
let server: TestServer | undefined;
let fake: FakeRawUploads;

beforeAll(() => {
	verifier = createIdTokenVerifier({
		userPoolId: TEST_USER_POOL_ID,
		clientId: TEST_CLIENT_ID,
		fetcher: issuer.fetcher,
	});
});

beforeEach(async () => {
	await resetDb(db);
	fake = createFakeRawUploads();
	await serve(fake);
});

afterAll(async () => {
	await server?.close();
	await closeDb(db);
});

async function serve(rawUploads: RawUploads) {
	await server?.close();
	server = await startServer(
		createApp({
			logger,
			corsAllowedOrigins: [],
			db,
			verifier,
			rawUploads,
			cdnBaseUrl: CDN_BASE_URL,
		}),
	);
}

async function createVideo(body: unknown) {
	if (server === undefined) throw new Error("no server");
	const response = await fetch(`${server.baseUrl}/v1/videos`, {
		method: "POST",
		headers: { "content-type": "application/json", authorization: `Bearer ${issuer.idToken()}` },
		body: JSON.stringify(body),
	});
	return { status: response.status, body: await response.json() };
}

function startedUpload() {
	const [start] = fake.calls;
	if (start?.op !== "start") throw new Error("expected the first call to start an upload");
	return start;
}

const validBody = { title: "  My clip  ", sizeBytes: 12 * MIB, contentType: "video/mp4" };

describe("POST /v1/videos", () => {
	it("creates a PENDING_UPLOAD video and returns one URL per part", async () => {
		const { status, body } = await createVideo(validBody);

		expect(status).toBe(201);
		const created = createVideoResponseSchema.parse(body);
		expect(created.partSize).toBe(PART_SIZE_BYTES);
		expect(created.parts.map((part) => part.partNumber)).toEqual([1, 2, 3]);

		const start = startedUpload();
		expect(start).toMatchObject({ key: `raw/${created.videoId}/source`, contentType: "video/mp4" });
		// The fake encodes the signed length in the URL: 5 + 5 + 2 MiB.
		expect(
			created.parts.map((part) => new URL(part.url).searchParams.get("contentLength")),
		).toEqual([String(PART_SIZE_BYTES), String(PART_SIZE_BYTES), String(2 * MIB)]);

		const user = await db.user.findFirstOrThrow();
		const row = await db.video.findUniqueOrThrow({ where: { id: created.videoId } });
		expect(row).toMatchObject({
			status: "PENDING_UPLOAD",
			ownerId: user.id,
			title: "My clip",
			sizeBytes: BigInt(12 * MIB),
			uploadId: start.uploadId,
			sourceKey: `raw/${created.videoId}/source`,
		});
	});

	it.each([
		["an unknown key", { ...validBody, ownerId: "someone" }],
		["a 101-character title", { ...validBody, title: "x".repeat(101) }],
		["a title of only spaces", { ...validBody, title: "   " }],
		["sizeBytes 0", { ...validBody, sizeBytes: 0 }],
		["fractional sizeBytes", { ...validBody, sizeBytes: 1.5 }],
		["sizeBytes over the cap", { ...validBody, sizeBytes: MAX_UPLOAD_BYTES + 1 }],
		["sizeBytes as a string", { ...validBody, sizeBytes: "1024" }],
		["a disallowed content type", { ...validBody, contentType: "video/avi" }],
	])("returns 400 VALIDATION_FAILED for %s and starts no upload", async (_name, requestBody) => {
		const { status, body } = await createVideo(requestBody);

		expect(status).toBe(400);
		const { error } = apiErrorResponseSchema.parse(body);
		expect(error.code).toBe("VALIDATION_FAILED");
		expect(error.details?.length).toBeGreaterThan(0);
		expect(fake.calls).toEqual([]);
		expect(await db.video.count()).toBe(0);
	});

	// The user row is deleted after it was loaded and before the insert, so the insert fails
	// on its owner foreign key: a real database error at exactly that step.
	function deletingOwnerOnStart(rawUploads: RawUploads): RawUploads {
		return {
			...rawUploads,
			start: async (key, contentType) => {
				await db.user.deleteMany();
				return rawUploads.start(key, contentType);
			},
		};
	}

	it("aborts the started upload and returns 500 when the insert fails", async () => {
		await serve(deletingOwnerOnStart(fake));

		const { status, body } = await createVideo(validBody);

		expect(status).toBe(500);
		expect(apiErrorResponseSchema.parse(body).error.code).toBe("INTERNAL");
		const start = startedUpload();
		expect(fake.calls[1]).toEqual({ op: "abort", key: start.key, uploadId: start.uploadId });
		expect(await db.video.count()).toBe(0);
	});

	it("still returns 500 for the insert failure when the abort fails too", async () => {
		await serve({
			...deletingOwnerOnStart(fake),
			abort: () => Promise.reject(new Error("S3 is down")),
		});

		const { status, body } = await createVideo(validBody);

		expect(status).toBe(500);
		expect(apiErrorResponseSchema.parse(body).error.code).toBe("INTERNAL");
	});
});

describe("GET /v1/videos/:id", () => {
	async function getVideo(id: string) {
		if (server === undefined) throw new Error("no server");
		const response = await fetch(`${server.baseUrl}/v1/videos/${id}`);
		return { status: response.status, body: await response.json() };
	}

	async function seedVideo(): Promise<string> {
		const owner = await upsertUserByCognitoSub(db, {
			cognitoSub: "owner-sub",
			email: "owner@example.com",
			displayName: null,
		});
		const id = newVideoId();
		await insertVideo(db, {
			id,
			ownerId: owner.id,
			title: "My clip",
			contentType: "video/mp4",
			sizeBytes: 1_024,
			uploadId: "upload-1",
		});
		return id;
	}

	it("returns a PENDING_UPLOAD video's status without a token, and no playbackUrl", async () => {
		const id = await seedVideo();

		const { status, body } = await getVideo(id);

		expect(status).toBe(200);
		expect(videoResponseSchema.parse(body)).toEqual({
			id,
			title: "My clip",
			status: "PENDING_UPLOAD",
			createdAt: expect.any(String),
		});
	});

	it("returns a READY video's playbackUrl on the CDN", async () => {
		const id = await seedVideo();
		await startProcessing(db, id);
		await markReady(db, id, {
			durationMs: 2_000,
			sourceWidth: 1280,
			sourceHeight: 720,
			renditions: [{ name: "240p", width: 426, height: 240, videoKbps: 400 }],
		});

		const { status, body } = await getVideo(id);

		expect(status).toBe(200);
		expect(videoResponseSchema.parse(body)).toMatchObject({
			status: "READY",
			playbackUrl: `${CDN_BASE_URL}/hls/${id}/master.m3u8`,
			durationMs: 2_000,
		});
	});

	it("returns 404 NOT_FOUND for an unknown ID", async () => {
		const { status, body } = await getVideo(newVideoId());

		expect(status).toBe(404);
		expect(apiErrorResponseSchema.parse(body).error.code).toBe("NOT_FOUND");
	});
});

describe("POST /v1/videos/:id/complete", () => {
	async function complete(id: string, sub?: string) {
		if (server === undefined) throw new Error("no server");
		const response = await fetch(`${server.baseUrl}/v1/videos/${id}/complete`, {
			method: "POST",
			headers: { authorization: `Bearer ${issuer.idToken(sub === undefined ? {} : { sub })}` },
		});
		return { status: response.status, body: await response.json() };
	}

	/** Creates a 12 MiB video through the API and returns its ID and the fake's upload ID. */
	async function startedVideo() {
		const created = createVideoResponseSchema.parse((await createVideo(validBody)).body);
		return { id: created.videoId, uploadId: startedUpload().uploadId };
	}

	/** Pretends the browser uploaded every planned part except `skip`. */
	function uploadParts(uploadId: string, skip?: number) {
		for (const part of planParts(validBody.sizeBytes)) {
			if (part.partNumber !== skip) fake.uploadPart(uploadId, part.partNumber, part.sizeBytes);
		}
	}

	const completeCalls = () => fake.calls.filter((call) => call.op === "complete");

	it("completes the upload with the parts in order, clears upload_id, and returns 202", async () => {
		const { id, uploadId } = await startedVideo();
		uploadParts(uploadId);

		const { status, body } = await complete(id);

		expect(status).toBe(202);
		expect(videoResponseSchema.parse(body)).toMatchObject({ id, status: "PENDING_UPLOAD" });
		const calls = completeCalls();
		expect(calls).toHaveLength(1);
		expect(calls[0]?.op === "complete" && calls[0].parts.map((p) => p.partNumber)).toEqual([
			1, 2, 3,
		]);
		expect(await db.video.findUniqueOrThrow({ where: { id } })).toMatchObject({ uploadId: null });
	});

	it("returns 202 again on a retry, without calling S3", async () => {
		const { id, uploadId } = await startedVideo();
		uploadParts(uploadId);
		await complete(id);
		const callsBefore = fake.calls.length;

		const { status } = await complete(id);

		expect(status).toBe(202);
		expect(fake.calls).toHaveLength(callsBefore);
	});

	it("returns 409 CONFLICT naming a missing last part, and leaves the row unchanged", async () => {
		const { id, uploadId } = await startedVideo();
		uploadParts(uploadId, 3);

		const { status, body } = await complete(id);

		expect(status).toBe(409);
		const { error } = apiErrorResponseSchema.parse(body);
		expect(error.code).toBe("CONFLICT");
		expect(error.details).toEqual([{ path: "parts.3", message: "Part 3 has not been uploaded" }]);
		expect(completeCalls()).toEqual([]);
		expect(await db.video.findUniqueOrThrow({ where: { id } })).toMatchObject({
			status: "PENDING_UPLOAD",
			uploadId,
		});
	});

	it("returns 409 CONFLICT for a part of the wrong size", async () => {
		const { id, uploadId } = await startedVideo();
		uploadParts(uploadId);
		fake.uploadPart(uploadId, 2, PART_SIZE_BYTES - 1);

		const { status, body } = await complete(id);

		expect(status).toBe(409);
		expect(apiErrorResponseSchema.parse(body).error.details?.[0]?.path).toBe("parts.2");
		expect(completeCalls()).toEqual([]);
		expect(await db.video.findUniqueOrThrow({ where: { id } })).toMatchObject({ uploadId });
	});

	it("returns 403 FORBIDDEN to another user", async () => {
		const { id, uploadId } = await startedVideo();
		uploadParts(uploadId);

		const { status, body } = await complete(id, "someone-else");

		expect(status).toBe(403);
		expect(apiErrorResponseSchema.parse(body).error.code).toBe("FORBIDDEN");
		expect(completeCalls()).toEqual([]);
	});

	it("returns 404 NOT_FOUND for an unknown ID", async () => {
		const { status } = await complete(newVideoId());

		expect(status).toBe(404);
	});

	it("returns 202 without calling S3 when the worker already moved the video to PROCESSING", async () => {
		const { id } = await startedVideo();
		await startProcessing(db, id);
		const callsBefore = fake.calls.length;

		const { status, body } = await complete(id);

		expect(status).toBe(202);
		expect(videoResponseSchema.parse(body)).toMatchObject({ status: "PROCESSING" });
		expect(fake.calls).toHaveLength(callsBefore);
	});

	it("returns 409 CONFLICT when S3 no longer knows the upload and the row is still pending", async () => {
		const { id, uploadId } = await startedVideo();
		await fake.abort(`raw/${id}/source`, uploadId);

		const { status, body } = await complete(id);

		expect(status).toBe(409);
		expect(apiErrorResponseSchema.parse(body).error.message).toBe(
			"Upload expired or was aborted; create a new video",
		);
	});

	it("answers two concurrent calls with 202 each, completing in S3 once", async () => {
		// S3's complete returns late, so the first call's database update lands well after
		// the upload is gone from S3: without serializing, the second call would see the
		// upload missing and the row still pending, and answer 409.
		await serve({
			...fake,
			complete: async (key, uploadId, parts) => {
				const result = await fake.complete(key, uploadId, parts);
				await new Promise((resolve) => setTimeout(resolve, 200));
				return result;
			},
		});
		const { id, uploadId } = await startedVideo();
		uploadParts(uploadId);

		const [a, b] = await Promise.all([complete(id), complete(id)]);

		expect([a.status, b.status]).toEqual([202, 202]);
		expect(completeCalls()).toHaveLength(1);
	});
});

describe("GET /v1/videos", () => {
	let ownerId: string;

	beforeEach(async () => {
		const owner = await upsertUserByCognitoSub(db, {
			cognitoSub: "feed-owner",
			email: "feed@example.com",
			displayName: null,
		});
		ownerId = owner.id;
	});

	type SeedStatus = "PENDING_UPLOAD" | "PROCESSING" | "READY";

	/** Inserts a video and moves it to `status` with the worker's transitions. */
	async function seed(title: string, status: SeedStatus = "READY"): Promise<string> {
		const id = newVideoId();
		await insertVideo(db, {
			id,
			ownerId,
			title,
			contentType: "video/mp4",
			sizeBytes: 1_024,
			uploadId: "upload-1",
		});
		if (status === "PENDING_UPLOAD") return id;
		await startProcessing(db, id);
		if (status === "PROCESSING") return id;
		await markReady(db, id, {
			durationMs: 2_000,
			sourceWidth: 1280,
			sourceHeight: 720,
			renditions: [{ name: "240p", width: 426, height: 240, videoKbps: 400 }],
		});
		return id;
	}

	/** Seeds in order, 2 ms apart, so created_at is strictly increasing. */
	async function seedInOrder(videos: [string, SeedStatus][]): Promise<string[]> {
		const ids: string[] = [];
		for (const [title, status] of videos) {
			ids.push(await seed(title, status));
			await new Promise((resolve) => setTimeout(resolve, 2));
		}
		return ids;
	}

	async function getPage(query: string) {
		if (server === undefined) throw new Error("no server");
		const response = await fetch(`${server.baseUrl}/v1/videos?${query}`);
		expect(response.status).toBe(200);
		return feedResponseSchema.parse(await response.json());
	}

	it("pages through only READY videos, newest first, ending with a null cursor", async () => {
		const ids = await seedInOrder([
			["r1", "READY"],
			["pending", "PENDING_UPLOAD"],
			["r2", "READY"],
			["r3", "READY"],
			["processing", "PROCESSING"],
			["r4", "READY"],
			["r5", "READY"],
		]);

		const first = await getPage("limit=2");
		const second = await getPage(`limit=2&cursor=${first.nextCursor}`);
		const third = await getPage(`limit=2&cursor=${second.nextCursor}`);

		expect([first, second, third].map((page) => page.videos.map((v) => v.title))).toEqual([
			["r5", "r4"],
			["r3", "r2"],
			["r1"],
		]);
		expect(first.nextCursor).not.toBeNull();
		expect(second.nextCursor).not.toBeNull();
		expect(third.nextCursor).toBeNull();
		expect(first.videos[0]?.playbackUrl).toBe(`${CDN_BASE_URL}/hls/${ids[6]}/master.m3u8`);
	});

	it("doesn't shift the next page when a video is created between pages", async () => {
		await seedInOrder([
			["r1", "READY"],
			["r2", "READY"],
			["r3", "READY"],
			["r4", "READY"],
		]);

		const first = await getPage("limit=2");
		await seed("newest");
		const second = await getPage(`limit=2&cursor=${first.nextCursor}`);

		expect(first.videos.map((v) => v.title)).toEqual(["r4", "r3"]);
		expect(second.videos.map((v) => v.title)).toEqual(["r2", "r1"]);
	});

	it("returns an empty first page with a null cursor when nothing is ready", async () => {
		await seed("pending", "PENDING_UPLOAD");

		expect(await getPage("")).toEqual({ videos: [], nextCursor: null });
	});
});
