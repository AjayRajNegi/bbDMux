import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { TestProject } from "vitest/node";

// Same major version as RDS in production.
const POSTGRES_IMAGE = "postgres:16";

/**
 * Vitest global setup for integration tests: gets an empty database, applies the real
 * migrations and provides its URL to the tests. Runs once per `vitest run`, in the main
 * process. Returns the teardown.
 *
 * Uses a throwaway Docker container, unless `TEST_DATABASE_URL` points at an existing
 * database (for example a local Postgres). Tests empty every table, so that database must
 * be dedicated to tests.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
	const existingUrl = process.env.TEST_DATABASE_URL;
	if (existingUrl) {
		migrate(existingUrl);
		project.provide("databaseUrl", existingUrl);
		return async () => {};
	}

	const container = await startPostgres();
	const databaseUrl = container.getConnectionUri();
	migrate(databaseUrl);
	project.provide("databaseUrl", databaseUrl);
	return async () => {
		await container.stop();
	};
}

async function startPostgres(): Promise<StartedPostgreSqlContainer> {
	try {
		return await new PostgreSqlContainer(POSTGRES_IMAGE).start();
	} catch (error) {
		throw new Error(
			"Could not start Postgres with Testcontainers. Is Docker running? " +
				"To use an existing database instead, set TEST_DATABASE_URL.",
			{ cause: error },
		);
	}
}

/** Runs `prisma migrate deploy` against `databaseUrl`: the same migrations production gets. */
function migrate(databaseUrl: string): void {
	const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
	// The CLI's entry point is not in the package's `exports`, so locate it from package.json.
	const prismaCli = join(
		dirname(createRequire(import.meta.url).resolve("prisma/package.json")),
		"build/index.js",
	);
	execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], {
		cwd: packageRoot,
		env: { ...process.env, DATABASE_URL: databaseUrl },
		stdio: ["ignore", "ignore", "inherit"],
	});
}
