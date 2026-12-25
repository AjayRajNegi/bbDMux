import { closeDb, createDb } from "@bbdmux/db";
import { apiErrorResponseSchema } from "@bbdmux/shared";
import { createLogger } from "@bbdmux/shared/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { createIdTokenVerifier } from "../middleware/auth";
import { UPLOAD_LIMIT_PER_HOUR } from "../middleware/rate-limit";
import { startServer, type TestServer } from "../testing/http";
import { createFakeRawUploads } from "../testing/raw-uploads";
import { createTestIssuer, TEST_CLIENT_ID, TEST_USER_POOL_ID } from "../testing/tokens";

const validBody = { title: "My clip", sizeBytes: 1024, contentType: "video/mp4" };

describe("/v1/videos without a database", () => {
	const logger = createLogger("api-test", "silent");
	// Nothing listens on port 1: every request that gets past the limits ends in a 500 when
	// the user is loaded, so these tests see only what happens before the database.
	const db = createDb({
		databaseUrl: "postgresql://test:test@127.0.0.1:1/test",
		logger,
		maxConnections: 1,
	});
	const issuer = createTestIssuer();
	const rawUploads = createFakeRawUploads();
	let server: TestServer;

	beforeAll(async () => {
		const verifier = createIdTokenVerifier({
			userPoolId: TEST_USER_POOL_ID,
			clientId: TEST_CLIENT_ID,
			fetcher: issuer.fetcher,
		});
		server = await startServer(
			createApp({
				logger,
				corsAllowedOrigins: [],
				db,
				verifier,
				rawUploads,
				cdnBaseUrl: "https://cdn.example.com",
			}),
		);
	});

	afterAll(async () => {
		await server.close();
		await closeDb(db);
	});

	function post(headers: Record<string, string>) {
		return fetch(`${server.baseUrl}/v1/videos`, {
			method: "POST",
			headers: { "content-type": "application/json", ...headers },
			body: JSON.stringify(validBody),
		});
	}

	it("returns 401 without a token", async () => {
		const response = await post({});

		expect(response.status).toBe(401);
		expect(rawUploads.calls).toEqual([]);
	});

	it("returns 429 RATE_LIMITED past the hourly upload limit, before touching the database", async () => {
		const auth = { authorization: `Bearer ${issuer.idToken({ sub: "uploader-sub" })}` };
		for (let i = 0; i < UPLOAD_LIMIT_PER_HOUR; i++) {
			expect((await post(auth)).status).toBe(500);
		}

		const limited = await post(auth);
		expect(limited.status).toBe(429);
		expect(limited.headers.get("ratelimit")).toContain('"per-user-uploads"');
		expect(apiErrorResponseSchema.parse(await limited.json()).error.code).toBe("RATE_LIMITED");
		expect(rawUploads.calls).toEqual([]);

		// Another user still has a budget: their request reaches the (dead) database.
		const other = await post({ authorization: `Bearer ${issuer.idToken({ sub: "other-sub" })}` });
		expect(other.status).toBe(500);
	});

	it("GET /v1/videos/:id returns 400 VALIDATION_FAILED for a malformed ID, before the database", async () => {
		const response = await fetch(`${server.baseUrl}/v1/videos/not-a-uuid`);

		expect(response.status).toBe(400);
		const { error } = apiErrorResponseSchema.parse(await response.json());
		expect(error.code).toBe("VALIDATION_FAILED");
		expect(error.details).toEqual([{ path: "id", message: "Must be a video ID (UUID)" }]);
	});

	it.each([
		["a cursor we didn't issue", "cursor=not-a-cursor", "cursor"],
		["limit=0", "limit=0", "limit"],
		["a limit over the maximum", "limit=51", "limit"],
	])(
		"GET /v1/videos returns 400 VALIDATION_FAILED for %s, before the database",
		async (_name, query, path) => {
			const response = await fetch(`${server.baseUrl}/v1/videos?${query}`);

			expect(response.status).toBe(400);
			const { error } = apiErrorResponseSchema.parse(await response.json());
			expect(error.code).toBe("VALIDATION_FAILED");
			expect(error.details?.map((detail) => detail.path)).toEqual([path]);
		},
	);
});
