import { setTimeout as sleep } from "node:timers/promises";
import type { Db } from "@bbdmux/db";
import type { Logger } from "@bbdmux/shared/node";

const IDLE_INTERVAL_MS = 20_000;

export interface WorkerDeps {
	signal: AbortSignal;
	logger: Logger;
	/** Unused until Module 5 records job progress. */
	db: Db;
}

export async function runWorker({ signal, logger }: WorkerDeps): Promise<void> {
	logger.info("worker started");
	while (!signal.aborted) {
		logger.debug("worker idle");
		await waitUnlessAborted(IDLE_INTERVAL_MS, signal);
	}
	logger.info("worker stopped");
}

async function waitUnlessAborted(ms: number, signal: AbortSignal): Promise<void> {
	try {
		await sleep(ms, undefined, { signal });
	} catch (error) {
		if (!signal.aborted) {
			throw error;
		}
	}
}
