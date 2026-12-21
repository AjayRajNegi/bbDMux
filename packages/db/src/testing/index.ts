import { createLogger } from "@bbdmux/shared/node";
import { inject } from "vitest";
import { createDb, type Db } from "../client";

declare module "vitest" {
	export interface ProvidedContext {
		/** URL of the freshly migrated test database, set by `global-setup.ts`. */
		databaseUrl: string;
	}
}

/** A client for the test database. Close it with `closeDb` in `afterAll`. */
export function createTestDb(): Db {
	return createDb({
		databaseUrl: inject("databaseUrl"),
		logger: createLogger("test", "silent"),
		// Integration files run one at a time; two connections cover a test plus a cleanup.
		maxConnections: 2,
	});
}

/**
 * Empties every application table in one `TRUNCATE ... RESTART IDENTITY CASCADE`, so tests
 * never see each other's rows. The list comes from the catalog, so new tables are included
 * without editing this; CASCADE makes the foreign-key order irrelevant.
 */
export async function resetDb(db: Db): Promise<void> {
	await db.$executeRaw`
		DO $$ BEGIN
			EXECUTE (
				SELECT 'TRUNCATE ' || string_agg(format('%I.%I', schemaname, tablename), ', ')
					|| ' RESTART IDENTITY CASCADE'
				FROM pg_tables
				WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
			);
		END $$`;
}
