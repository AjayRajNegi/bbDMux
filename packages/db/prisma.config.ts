import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Prisma 7 no longer reads `.env` itself. Load it with Node's built-in parser, the same one
// the services use through `--env-file`; variables already set in the shell win.
if (existsSync(".env")) {
	process.loadEnvFile(".env");
}

export default defineConfig({
	schema: "prisma/schema.prisma",
	migrations: {
		path: "prisma/migrations",
	},
	datasource: {
		// Optional on purpose: `prisma generate` runs in CI's build, where there is no database.
		// Commands that connect (`migrate deploy`, `migrate dev`) fail clearly without it.
		url: process.env.DATABASE_URL,
		// Only `prisma migrate diff --from-migrations` needs this; `migrate dev` creates its own.
		shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
	},
});
