import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "./client";
import { createTestDb, resetDb } from "./testing";
import { upsertUserByCognitoSub } from "./users";

const db = createTestDb();

beforeEach(async () => {
	await resetDb(db);
});

afterAll(async () => {
	await closeDb(db);
});

describe("upsertUserByCognitoSub", () => {
	it("inserts a user on first sight", async () => {
		const user = await upsertUserByCognitoSub(db, {
			cognitoSub: "sub-1",
			email: "a@example.com",
			displayName: "Ada",
		});

		expect(user).toEqual({
			id: expect.any(String),
			cognitoSub: "sub-1",
			email: "a@example.com",
			displayName: "Ada",
			createdAt: expect.any(Date),
		});
	});

	it("updates the email but keeps the display name on later calls", async () => {
		const first = await upsertUserByCognitoSub(db, {
			cognitoSub: "sub-1",
			email: "old@example.com",
			displayName: "Ada",
		});

		const second = await upsertUserByCognitoSub(db, {
			cognitoSub: "sub-1",
			email: "new@example.com",
			displayName: "Someone else",
		});

		expect(second).toEqual({ ...first, email: "new@example.com" });
	});

	it("creates exactly one row when first calls race", async () => {
		const input = { cognitoSub: "sub-race", email: "r@example.com", displayName: null };

		const users = await Promise.all(
			Array.from({ length: 5 }, () => upsertUserByCognitoSub(db, input)),
		);

		expect(new Set(users.map((user) => user.id)).size).toBe(1);
		expect(await db.user.count({ where: { cognitoSub: "sub-race" } })).toBe(1);
	});
});
