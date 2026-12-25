import { randomBytes } from "node:crypto";
import { HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { closeDb } from "@bbdmux/db";
import { createTestDb, resetDb } from "@bbdmux/db/testing";
import {
	apiErrorResponseSchema,
	createVideoResponseSchema,
	MIB,
	PART_SIZE_BYTES,
	rawSourceKey,
	videoResponseSchema,
} from "@bbdmux/shared";
import { createLogger } from "@bbdmux/shared/node";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { createIdTokenVerifier } from "../middleware/auth";
import { createS3RawUploads } from "../storage/raw-uploads";
import { startServer, type TestServer } from "../testing/http";
import { createTestIssuer, TEST_CLIENT_ID, TEST_USER_POOL_ID } from "../testing/tokens";

// The `test` environment only, never `dev`: a running dev worker would pick up these
// objects. Fail loudly instead of skipping, so a misconfigured run can't pass.
const bucket = process.env.TEST_RAW_BUCKET;
const region = process.env.AWS_REGION;
if (!bucket || !region) {
	throw new Error(
		"test:aws needs TEST_RAW_BUCKET (e.g. bbdmux-test-raw) and AWS_REGION, plus AWS_PROFILE " +
			"for a profile that can reach the test environment. See the README.",
	);
}

// `app_origins` in infra/terraform/environments/test/main.tf: the only origin the raw
// bucket's CORS rule allows.
const APP_ORIGIN = "http://localhost:3001";

// Two parts: a full 5 MiB part and a 1 MiB + 1 byte last one, so the last part's odd
// length is signed and checked too.
const FIXTURE_SIZE = 6 * MIB + 1;

const db = createTestDb();
const issuer = createTestIssuer();
const rawUploads = createS3RawUploads({ bucket, region });
// Only the test reads the bucket: the developer's local policy has the worker's
// `s3:GetObject`. The API code never does (TDD §10).
const s3 = new S3Client({ region });
let server: TestServer;

beforeAll(async () => {
	const verifier = createIdTokenVerifier({
		userPoolId: TEST_USER_POOL_ID,
		clientId: TEST_CLIENT_ID,
		fetcher: issuer.fetcher,
	});
	server = await startServer(
		createApp({
			logger: createLogger("api-test", "silent"),
			corsAllowedOrigins: [APP_ORIGIN],
			db,
			verifier,
			rawUploads,
			cdnBaseUrl: "https://cdn.example.com",
		}),
	);
});

beforeEach(async () => {
	await resetDb(db);
});

afterAll(async () => {
	await server.close();
	await closeDb(db);
	s3.destroy();
});

async function api(method: "GET" | "POST", path: string, body?: unknown) {
	const response = await fetch(`${server.baseUrl}${path}`, {
		method,
		headers: {
			authorization: `Bearer ${issuer.idToken()}`,
			...(body === undefined ? {} : { "content-type": "application/json" }),
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	return { status: response.status, body: await response.json() };
}

/** `POST /v1/videos` for the fixture: the video ID and its presigned parts. */
async function createFixtureVideo() {
	const { status, body } = await api("POST", "/v1/videos", {
		title: "test:aws upload",
		sizeBytes: FIXTURE_SIZE,
		contentType: "video/mp4",
	});
	expect(status).toBe(201);
	return createVideoResponseSchema.parse(body);
}

/** What the browser does: `PUT` each part's bytes to its URL. `fetch` sets Content-Length. */
async function putPart(url: string, bytes: Uint8Array): Promise<number> {
	const response = await fetch(url, { method: "PUT", body: bytes });
	return response.status;
}

/** A browser's CORS preflight. Node's fetch doesn't enforce CORS, so tests send it by hand. */
function preflight(url: string, origin: string): Promise<Response> {
	return fetch(url, {
		method: "OPTIONS",
		headers: {
			origin,
			"access-control-request-method": "PUT",
			"access-control-request-headers": "content-type",
		},
	});
}

/** Aborts a video's still-pending upload, so its parts don't wait a day for the lifecycle rule. */
async function abortPendingUpload(videoId: string): Promise<void> {
	const row = await db.video.findUniqueOrThrow({ where: { id: videoId } });
	if (row.uploadId === null) throw new Error(`video ${videoId} has no pending upload to abort`);
	await rawUploads.abort(rawSourceKey(videoId), row.uploadId);
}

describe("upload end to end against the test bucket", () => {
	it("creates, uploads both parts, completes, and leaves an object and a completed row", async () => {
		const fixture = randomBytes(FIXTURE_SIZE);
		const created = await createFixtureVideo();
		expect(created.parts.map((part) => part.partNumber)).toEqual([1, 2]);

		for (const part of created.parts) {
			const start = (part.partNumber - 1) * PART_SIZE_BYTES;
			const bytes = fixture.subarray(start, start + PART_SIZE_BYTES);
			expect(await putPart(part.url, bytes)).toBe(200);
		}

		const completed = await api("POST", `/v1/videos/${created.videoId}/complete`);
		expect(completed.status).toBe(202);
		const row = await db.video.findUniqueOrThrow({ where: { id: created.videoId } });
		expect(row).toMatchObject({ uploadId: null, status: "PENDING_UPLOAD" });

		const head = await s3.send(
			new HeadObjectCommand({ Bucket: bucket, Key: rawSourceKey(created.videoId) }),
		);
		expect(head.ContentLength).toBe(FIXTURE_SIZE);

		const shown = await api("GET", `/v1/videos/${created.videoId}`);
		expect(shown.status).toBe(200);
		const video = videoResponseSchema.parse(shown.body);
		expect(video.status).toBe("PENDING_UPLOAD");
		expect(video).not.toHaveProperty("playbackUrl");
	});

	it("answers 409 when only part 1 was uploaded, then aborts the upload", async () => {
		const created = await createFixtureVideo();
		try {
			const [first] = created.parts;
			if (first === undefined) throw new Error("expected a first part");
			expect(await putPart(first.url, randomBytes(PART_SIZE_BYTES))).toBe(200);

			const { status, body } = await api("POST", `/v1/videos/${created.videoId}/complete`);

			expect(status).toBe(409);
			expect(apiErrorResponseSchema.parse(body).error.details).toEqual([
				{ path: "parts.2", message: "Part 2 has not been uploaded" },
			]);
		} finally {
			await abortPendingUpload(created.videoId);
		}
	});

	it("lets the app origin, and only it, preflight a PUT to a part URL", async () => {
		const created = await createFixtureVideo();
		try {
			const [first] = created.parts;
			if (first === undefined) throw new Error("expected a first part");

			const allowed = await preflight(first.url, APP_ORIGIN);
			expect(allowed.status).toBe(200);
			expect(allowed.headers.get("access-control-allow-origin")).toBe(APP_ORIGIN);
			expect(allowed.headers.get("access-control-allow-methods")).toContain("PUT");

			const other = await preflight(first.url, "https://evil.example.com");
			expect(other.headers.get("access-control-allow-origin")).toBeNull();
		} finally {
			await abortPendingUpload(created.videoId);
		}
	});
});
