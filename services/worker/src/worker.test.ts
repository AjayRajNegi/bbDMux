import { closeDb, createDb } from "@bbdmux/db";
import { createLogger } from "@bbdmux/shared/node";
import { afterAll, describe, expect, it } from "vitest";
import { runWorker } from "./worker";

const logger = createLogger("worker-test", "silent");
// Never queried: the pool connects lazily, so no database is needed.
const db = createDb({
	databaseUrl: "postgresql://test:test@127.0.0.1:1/test",
	logger,
	maxConnections: 1,
});

afterAll(async () => {
	await closeDb(db);
});

describe("runWorker", () => {
	it("resolves at once when the signal is already aborted", async () => {
		await expect(runWorker({ signal: AbortSignal.abort(), logger, db })).resolves.toBeUndefined();
	});

	// The idle wait is 20 s, far above Vitest's 5 s timeout, so this only passes if
	// aborting cuts the wait short instead of waiting it out.
	it("stops during the idle wait when the signal aborts", async () => {
		const controller = new AbortController();
		const running = runWorker({ signal: controller.signal, logger, db });

		controller.abort();

		await expect(running).resolves.toBeUndefined();
	});
});
