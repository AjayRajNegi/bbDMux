import { closeDb, createDb } from "@bbdmux/db";
import { apiErrorResponseSchema } from "@bbdmux/shared";
import { createLogger } from "@bbdmux/shared/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { startServer, type TestServer } from "../testing/http";
import { createFakeRawUploads } from "../testing/raw-uploads";
import { createTestIssuer, TEST_CLIENT_ID, TEST_USER_POOL_ID } from "../testing/tokens";
import { createIdTokenVerifier } from "./auth";
import { IP_LIMIT_PER_MINUTE, USER_LIMIT_PER_MINUTE } from "./rate-limit";

const APP_ORIGIN = "https://app.example.com";

describe("rate limits and CORS", () => {
	const logger = createLogger("api-test", "silent");
	// Nothing listens on port 1. Signed-in requests below therefore end in a 500 after the
	// limiter has counted them, which is all the per-user test needs.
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
				corsAllowedOrigins: [APP_ORIGIN],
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

	// `trust proxy` is 1, so X-Forwarded-For picks `req.ip`: each test uses its own
	// documentation-range address and so its own per-IP budget.
	function get(path: string, ip: string, headers: Record<string, string> = {}) {
		return fetch(`${server.baseUrl}${path}`, { headers: { "x-forwarded-for": ip, ...headers } });
	}

	async function spend(count: number, path: string, ip: string, headers?: Record<string, string>) {
		for (let i = 0; i < count; i++) {
			await get(path, ip, headers);
		}
	}

	it("returns 429 RATE_LIMITED with Retry-After past the per-IP limit, per IP", async () => {
		await spend(IP_LIMIT_PER_MINUTE, "/v1/nope", "203.0.113.1");

		const limited = await get("/v1/nope", "203.0.113.1");
		expect(limited.status).toBe(429);
		expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
		expect(limited.headers.get("ratelimit")).toContain('"per-ip"');
		const body = apiErrorResponseSchema.parse(await limited.json());
		expect(body.error.code).toBe("RATE_LIMITED");
		expect(body.error.requestId).toBe(limited.headers.get("x-request-id"));

		const otherIp = await get("/v1/nope", "203.0.113.2");
		expect(otherIp.status).toBe(404);
	});

	it("keeps /healthz working past the per-IP limit", async () => {
		await spend(IP_LIMIT_PER_MINUTE + 1, "/v1/nope", "203.0.113.3");

		const health = await get("/healthz", "203.0.113.3");
		expect(health.status).toBe(200);
	});

	it("gives two users behind one IP separate per-user budgets", async () => {
		const ip = "203.0.113.4";
		const alice = { authorization: `Bearer ${issuer.idToken({ sub: "alice-sub" })}` };
		const bob = { authorization: `Bearer ${issuer.idToken({ sub: "bob-sub" })}` };
		await spend(USER_LIMIT_PER_MINUTE, "/v1/me", ip, alice);

		const aliceOver = await get("/v1/me", ip, alice);
		expect(aliceOver.status).toBe(429);
		expect(aliceOver.headers.get("retry-after")).not.toBeNull();

		// Bob isn't limited; his request reaches the (dead) database instead.
		const bobFirst = await get("/v1/me", ip, bob);
		expect(bobFirst.status).toBe(500);
	});

	it("keeps Access-Control-Allow-Origin on a 429, so the browser sees the 429", async () => {
		const ip = "203.0.113.5";
		await spend(IP_LIMIT_PER_MINUTE, "/v1/nope", ip);

		const limited = await get("/v1/nope", ip, { origin: APP_ORIGIN });
		expect(limited.status).toBe(429);
		expect(limited.headers.get("access-control-allow-origin")).toBe(APP_ORIGIN);
		expect(limited.headers.get("access-control-expose-headers")).toBe("x-request-id,Retry-After");
	});

	function preflight(origin: string) {
		return fetch(`${server.baseUrl}/v1/me`, {
			method: "OPTIONS",
			headers: {
				origin,
				"access-control-request-method": "GET",
				"access-control-request-headers": "authorization",
			},
		});
	}

	it("answers a preflight from the app origin with the allowed headers and max age", async () => {
		const response = await preflight(APP_ORIGIN);

		expect(response.status).toBe(204);
		expect(response.headers.get("access-control-allow-origin")).toBe(APP_ORIGIN);
		expect(response.headers.get("access-control-allow-methods")).toBe("GET,POST");
		expect(response.headers.get("access-control-allow-headers")).toBe("Authorization,Content-Type");
		expect(response.headers.get("access-control-max-age")).toBe("600");
		expect(response.headers.get("access-control-allow-credentials")).toBeNull();
	});

	it("grants no CORS to another origin, without erroring", async () => {
		const response = await preflight("https://evil.example.com");

		expect(response.status).toBe(204);
		expect(response.headers.get("access-control-allow-origin")).toBeNull();
	});
});
