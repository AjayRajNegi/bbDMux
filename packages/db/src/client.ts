import type { Logger } from "@bbdmux/shared/node";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client";

export interface CreateDbOptions {
	databaseUrl: string;
	logger: Logger;
	maxConnections: number;
}

const CONNECTION_TIMEOUT_MS = 5_000;

/**
 * Creates a Prisma client on a `pg` pool. Nothing connects until the first query.
 * Only warnings and errors are logged, and without argument values: query logging stays
 * off and error messages are minimal, because parameters can hold personal data.
 */
export function createDb({ databaseUrl, logger, maxConnections }: CreateDbOptions) {
	const adapter = new PrismaPg({
		connectionString: databaseUrl,
		max: maxConnections,
		connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
	});
	const db = new PrismaClient({
		adapter,
		errorFormat: "minimal",
		log: [
			{ emit: "event", level: "warn" },
			{ emit: "event", level: "error" },
		],
	});

	db.$on("warn", (event) => {
		logger.warn({ target: event.target }, event.message);
	});
	db.$on("error", (event) => {
		logger.error({ target: event.target }, event.message);
	});

	return db;
}

export type Db = ReturnType<typeof createDb>;

export async function closeDb(db: Db): Promise<void> {
	await db.$disconnect();
}

/**
 * Runs `SELECT 1` and rejects if it fails or takes longer than `timeoutMs`. Services call
 * it at startup so a wrong URL or an unreachable database stops the process at once.
 */
export async function pingDb(db: Db, timeoutMs: number): Promise<void> {
	let timer: NodeJS.Timeout | undefined;
	const timeout = new Promise<never>((_resolve, reject) => {
		timer = setTimeout(() => {
			reject(new Error(`Database did not answer SELECT 1 within ${String(timeoutMs)} ms`));
		}, timeoutMs);
	});
	try {
		await Promise.race([db.$queryRaw`SELECT 1`, timeout]);
	} finally {
		clearTimeout(timer);
	}
}

/**
 * The host and port of a database URL, for log messages: never the user or password.
 * Returns "unknown host" for libpq keyword strings (`host=... dbname=...`), which are not URLs.
 */
export function databaseHost(databaseUrl: string): string {
	if (!URL.canParse(databaseUrl)) {
		return "unknown host";
	}
	return new URL(databaseUrl).host;
}
