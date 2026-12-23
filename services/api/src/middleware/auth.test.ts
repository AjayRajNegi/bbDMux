import { apiErrorResponseSchema } from "@bbdmux/shared";
import { createLogger } from "@bbdmux/shared/node";
import { FetchError } from "aws-jwt-verify/error";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startServer, type TestServer } from "../testing/http";
import {
	createTestIssuer,
	TEST_CLIENT_ID,
	TEST_ISSUER,
	TEST_USER_POOL_ID,
} from "../testing/tokens";
import { createIdTokenVerifier, requireAuth, requireIdentity } from "./auth";
import { handleError } from "./error-handler";
import { requestLogger } from "./request-logger";

const issuer = createTestIssuer();
const hourAgo = Math.floor(Date.now() / 1000) - 3600;

describe("requireAuth", () => {
	const logLines: string[] = [];
	let server: TestServer;
	let unreachable: TestServer;

	function appWith(fetcher: Parameters<typeof createIdTokenVerifier>[0]["fetcher"]) {
		const verifier = createIdTokenVerifier({
			userPoolId: TEST_USER_POOL_ID,
			clientId: TEST_CLIENT_ID,
			fetcher,
		});
		const logger = createLogger("api-test", "info", {
			write: (line: string) => logLines.push(line),
		});
		const app = express();
		app.use(requestLogger(logger));
		app.get("/me", requireAuth(verifier), (req, res) => {
			res.json(requireIdentity(req));
		});
		app.get("/unguarded", (req, res) => {
			res.json(requireIdentity(req));
		});
		app.use(handleError);
		return app;
	}

	beforeAll(async () => {
		server = await startServer(appWith(issuer.fetcher));
		unreachable = await startServer(
			appWith({
				fetch: (uri) => Promise.reject(new FetchError(uri, "connect ECONNREFUSED")),
			}),
		);
	});

	afterAll(async () => {
		await server.close();
		await unreachable.close();
	});

	beforeEach(() => {
		logLines.length = 0;
	});

	function getMe(authorization?: string, base = server.baseUrl): Promise<Response> {
		return fetch(`${base}/me`, {
			headers: authorization === undefined ? {} : { authorization },
		});
	}

	async function expectUnauthorized(response: Response) {
		expect(response.status).toBe(401);
		expect(response.headers.get("www-authenticate")).toBe("Bearer");
		const body = apiErrorResponseSchema.parse(await response.json());
		expect(body.error.code).toBe("UNAUTHORIZED");
		return body.error.message;
	}

	it("passes the verified identity to the handler", async () => {
		const response = await getMe(`Bearer ${issuer.idToken()}`);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			sub: "6f1c2d3e-0000-4000-8000-000000000001",
			email: "viewer@example.com",
			name: "Test Viewer",
		});
	});

	it("gives a null name when the token has none", async () => {
		const response = await getMe(`Bearer ${issuer.idToken({ name: undefined })}`);

		expect(await response.json()).toMatchObject({ name: null });
	});

	it("accepts the scheme in any case", async () => {
		const response = await getMe(`bearer ${issuer.idToken()}`);

		expect(response.status).toBe(200);
	});

	it("rejects a request without an Authorization header", async () => {
		await expectUnauthorized(await getMe());
	});

	it("rejects a Basic scheme", async () => {
		await expectUnauthorized(await getMe("Basic dXNlcjpwYXNz"));
	});

	it("rejects an empty bearer token", async () => {
		await expectUnauthorized(await getMe("Bearer "));
	});

	it.each([
		["an expired token", () => issuer.idToken({ iat: hourAgo - 60, exp: hourAgo }), "expired"],
		["a wrong audience", () => issuer.idToken({ aud: "other-client" }), "wrong audience"],
		[
			"a wrong issuer",
			() => issuer.idToken({ iss: TEST_ISSUER.replace("TestPool1", "OtherPool") }),
			"wrong issuer",
		],
		["an access token", () => issuer.idToken({ token_use: "access" }), "wrong token_use"],
		["a signature from another key", () => issuer.forgedToken(), "bad signature"],
		["garbage", () => "not-a-jwt", "malformed"],
	])("rejects %s with one generic message and logs why", async (_case, token, reason) => {
		const message = await expectUnauthorized(await getMe(`Bearer ${token()}`));

		expect(message).toBe("Invalid or expired token");
		expect(logLines.some((line) => line.includes(`"reason":"${reason}"`))).toBe(true);
	});

	it("rejects a valid token without an email claim", async () => {
		await expectUnauthorized(await getMe(`Bearer ${issuer.idToken({ email: undefined })}`));
		expect(logLines.some((line) => line.includes('"level":40'))).toBe(true);
	});

	it("returns 503, not 401, when the JWKS can't be fetched", async () => {
		const response = await getMe(`Bearer ${issuer.idToken()}`, unreachable.baseUrl);

		expect(response.status).toBe(503);
		const body = apiErrorResponseSchema.parse(await response.json());
		expect(body.error.code).toBe("SERVICE_UNAVAILABLE");
		expect(
			logLines.some((line) => line.includes('"level":50') && line.includes("ECONNREFUSED")),
		).toBe(true);
	});

	it("never writes the token to the log", async () => {
		const valid = issuer.idToken();
		const forged = issuer.forgedToken();
		await getMe(`Bearer ${valid}`);
		await getMe(`Bearer ${forged}`);
		await getMe(`Bearer ${valid}`, unreachable.baseUrl);

		expect(logLines.length).toBeGreaterThan(0);
		for (const token of [valid, forged]) {
			// The signature alone would be enough to replay a captured token.
			const signature = token.split(".")[2] ?? token;
			expect(logLines.join("\n")).not.toContain(signature);
		}
	});

	it("throws a programming error when requireIdentity runs without requireAuth", async () => {
		const response = await fetch(`${server.baseUrl}/unguarded`);

		expect(response.status).toBe(500);
	});
});
