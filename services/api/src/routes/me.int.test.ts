import { closeDb } from "@bbdmux/db";
import { createTestDb, resetDb } from "@bbdmux/db/testing";
import { meResponseSchema } from "@bbdmux/shared";
import { createLogger } from "@bbdmux/shared/node";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { createIdTokenVerifier } from "../middleware/auth";
import { startServer, type TestServer } from "../testing/http";
import { createFakeRawUploads } from "../testing/raw-uploads";
import { createTestIssuer, TEST_CLIENT_ID, TEST_USER_POOL_ID } from "../testing/tokens";

const db = createTestDb();
const issuer = createTestIssuer();
let server: TestServer;

beforeAll(async () => {
	const verifier = createIdTokenVerifier({
		userPoolId: TEST_USER_POOL_ID,
		clientId: TEST_CLIENT_ID,
		fetcher: issuer.fetcher,
	});
	const logger = createLogger("api-test", "silent");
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

beforeEach(async () => {
	await resetDb(db);
});

afterAll(async () => {
	await server.close();
	await closeDb(db);
});

async function getMe(token?: string) {
	const response = await fetch(`${server.baseUrl}/v1/me`, {
		headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
	});
	return { status: response.status, body: await response.json() };
}

describe("GET /v1/me", () => {
	it("creates the user on the first request and returns the same one afterwards", async () => {
		const first = await getMe(issuer.idToken());
		const second = await getMe(issuer.idToken());

		expect(first.status).toBe(200);
		const me = meResponseSchema.parse(first.body);
		expect(me).toEqual({
			id: expect.any(String),
			email: "viewer@example.com",
			displayName: "Test Viewer",
			createdAt: expect.any(String),
		});
		expect(second.body).toEqual(first.body);

		const row = await db.user.findUniqueOrThrow({ where: { id: me.id } });
		expect(row.cognitoSub).toBe("6f1c2d3e-0000-4000-8000-000000000001");
		expect(row.createdAt.toISOString()).toBe(me.createdAt);
	});

	it("updates the email from the token and keeps the display name", async () => {
		await getMe(issuer.idToken());

		const { body } = await getMe(issuer.idToken({ email: "new@example.com", name: "Renamed" }));

		expect(meResponseSchema.parse(body)).toMatchObject({
			email: "new@example.com",
			displayName: "Test Viewer",
		});
		const rows = await db.user.findMany();
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ email: "new@example.com", displayName: "Test Viewer" });
	});

	it("creates exactly one user when two first requests race", async () => {
		const [a, b] = await Promise.all([getMe(issuer.idToken()), getMe(issuer.idToken())]);

		expect([a.status, b.status]).toEqual([200, 200]);
		expect(meResponseSchema.parse(a.body).id).toBe(meResponseSchema.parse(b.body).id);
		expect(await db.user.count()).toBe(1);
	});

	it("returns 401 and writes nothing without a token", async () => {
		const { status } = await getMe();

		expect(status).toBe(401);
		expect(await db.user.count()).toBe(0);
	});
});
