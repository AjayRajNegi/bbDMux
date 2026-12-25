import { closeDb, createDb } from "@bbdmux/db";
import { apiErrorResponseSchema } from "@bbdmux/shared";
import { createLogger } from "@bbdmux/shared/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { createIdTokenVerifier } from "./middleware/auth";
import { startServer, type TestServer } from "./testing/http";
import { createFakeRawUploads } from "./testing/raw-uploads";
import { createTestIssuer, TEST_CLIENT_ID, TEST_USER_POOL_ID } from "./testing/tokens";

describe("createApp", () => {
	const logger = createLogger("api-test", "silent");
	// Nothing listens on port 1, so this stands in for a stopped database: liveness must
	// not depend on it. The pool connects lazily, so creating the client does no I/O.
	const db = createDb({
		databaseUrl: "postgresql://test:test@127.0.0.1:1/test",
		logger,
		maxConnections: 1,
	});
	const issuer = createTestIssuer();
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
				rawUploads: createFakeRawUploads(),
				cdnBaseUrl: "https://cdn.example.com",
			}),
		);
	});

	afterAll(async () => {
		await server.close();
		await closeDb(db);
	});

	function postJson(body: string): Promise<Response> {
		return fetch(`${server.baseUrl}/v1/anything`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body,
		});
	}

	it("GET /healthz returns 200 and { status: ok } while the database is unreachable", async () => {
		const response = await fetch(`${server.baseUrl}/healthz`);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ status: "ok" });
	});

	it("GET /v1/me returns 401 without a token", async () => {
		const response = await fetch(`${server.baseUrl}/v1/me`);

		expect(response.status).toBe(401);
	});

	it("GET /v1/me returns 500, not 401, when the database is down but the token is fine", async () => {
		const response = await fetch(`${server.baseUrl}/v1/me`, {
			headers: { authorization: `Bearer ${issuer.idToken()}` },
		});

		expect(response.status).toBe(500);
		expect(apiErrorResponseSchema.parse(await response.json()).error.code).toBe("INTERNAL");
	});

	it("returns 404 NOT_FOUND in the shared error shape for an unknown route", async () => {
		const response = await fetch(`${server.baseUrl}/v1/nope`);

		expect(response.status).toBe(404);
		const body = apiErrorResponseSchema.parse(await response.json());
		expect(body.error.code).toBe("NOT_FOUND");
		expect(body.error.message).toBe("No route for GET /v1/nope");
	});

	it("returns 400 BAD_REQUEST for malformed JSON", async () => {
		const response = await postJson("{bad");

		expect(response.status).toBe(400);
		const body = apiErrorResponseSchema.parse(await response.json());
		expect(body.error.code).toBe("BAD_REQUEST");
	});

	it("returns 413 PAYLOAD_TOO_LARGE for a body over the limit", async () => {
		const response = await postJson(JSON.stringify({ padding: "x".repeat(20_000) }));

		expect(response.status).toBe(413);
		const body = apiErrorResponseSchema.parse(await response.json());
		expect(body.error.code).toBe("PAYLOAD_TOO_LARGE");
	});

	it("puts the x-request-id header value in the error body", async () => {
		const response = await fetch(`${server.baseUrl}/v1/nope`);

		const body = apiErrorResponseSchema.parse(await response.json());
		expect(body.error.requestId).toMatch(/^[0-9a-f-]{36}$/);
		expect(response.headers.get("x-request-id")).toBe(body.error.requestId);
	});
});
