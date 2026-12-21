import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "./client";
import { createTestDb, resetDb } from "./testing";

const db = createTestDb();

beforeEach(async () => {
	await resetDb(db);
});

afterAll(async () => {
	await closeDb(db);
});

describe("initial migration", () => {
	it("creates the video_status enum with the four statuses in order", async () => {
		const rows = await db.$queryRaw`
			SELECT e.enumlabel AS label
			FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
			WHERE t.typname = 'video_status'
			ORDER BY e.enumsortorder`;

		expect(rows).toEqual([
			{ label: "PENDING_UPLOAD" },
			{ label: "PROCESSING" },
			{ label: "READY" },
			{ label: "FAILED" },
		]);
	});

	it("creates the users and videos tables", async () => {
		const rows = await db.$queryRaw`
			SELECT tablename FROM pg_tables
			WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
			ORDER BY tablename`;

		expect(rows).toEqual([{ tablename: "users" }, { tablename: "videos" }]);
	});

	it("limits videos_feed_idx to READY videos", async () => {
		const rows = await db.$queryRaw`
			SELECT indexdef FROM pg_indexes WHERE indexname = 'videos_feed_idx'`;

		expect(rows).toEqual([
			{
				indexdef:
					"CREATE INDEX videos_feed_idx ON public.videos USING btree (created_at DESC, id) " +
					"WHERE (status = 'READY'::video_status)",
			},
		]);
	});
});

describe("resetDb", () => {
	it("empties tables that reference each other", async () => {
		await db.$executeRaw`
			INSERT INTO users (id, cognito_sub, email)
			VALUES ('0190a3c4-7b2e-7c1d-9f00-1a2b3c4d5e6f', 'sub-1', 'a@example.com')`;
		await db.$executeRaw`
			INSERT INTO videos (id, owner_id, title, content_type, size_bytes, source_key)
			VALUES ('0190a3c4-7b2e-7c1d-9f00-1a2b3c4d5e70', '0190a3c4-7b2e-7c1d-9f00-1a2b3c4d5e6f',
				't', 'video/mp4', 1, 'raw/0190a3c4-7b2e-7c1d-9f00-1a2b3c4d5e70/source')`;

		await resetDb(db);

		const rows = await db.$queryRaw`
			SELECT (SELECT count(*) FROM users)::int AS users, (SELECT count(*) FROM videos)::int AS videos`;
		expect(rows).toEqual([{ users: 0, videos: 0 }]);
	});
});
