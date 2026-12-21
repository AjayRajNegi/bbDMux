import { closeDb, createDb, databaseHost, pingDb } from "@bbdmux/db";
import { createLogger, exitOnCrash, stopOnSignal } from "@bbdmux/shared/node";
import { config } from "./config";
import { runWorker } from "./worker";

const SHUTDOWN_TIMEOUT_MS = 25_000;
const DB_STARTUP_TIMEOUT_MS = 5_000;
// The worker handles one job at a time, so it rarely needs more than one connection; the
// second covers a transaction overlapping another query. db.t4g.micro allows ~80 in total.
const DB_MAX_CONNECTIONS = 2;

const logger = createLogger("worker", config.LOG_LEVEL);
exitOnCrash(logger);

const db = createDb({
	databaseUrl: config.DATABASE_URL,
	logger,
	maxConnections: DB_MAX_CONNECTIONS,
});
try {
	await pingDb(db, DB_STARTUP_TIMEOUT_MS);
} catch (error) {
	logger.fatal(
		{ err: error, host: databaseHost(config.DATABASE_URL) },
		"cannot reach the database",
	);
	process.exit(1);
}

const controller = new AbortController();
const running = runWorker({ signal: controller.signal, logger, db });

// Aborting abandons the current message instead of finishing it: it is not deleted,
// so SQS makes it visible again after the visibility timeout and another task retries it.
// The pool closes only after the loop has stopped using it.
stopOnSignal(logger, SHUTDOWN_TIMEOUT_MS, async () => {
	controller.abort();
	await running;
	await closeDb(db);
});

await running;
