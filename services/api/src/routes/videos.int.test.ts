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
	MAX_UPLOAD_BYTES,
	MIB,
	newVideoId,
	PART_SIZE_BYTES,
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
