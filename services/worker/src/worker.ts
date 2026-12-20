import { setTimeout as sleep } from "node:timers/promises";
import type { Logger } from "@bbdmux/shared/node";

// Matches the 20 s SQS long poll that replaces this idle wait in Module 5.
const IDLE_INTERVAL_MS = 20_000;

export interface WorkerDeps {
	signal: AbortSignal;
	logger: Logger;
}

/**
 * Runs until `signal` aborts, then resolves. For now it only idles; Module 5 replaces
 * the wait with an SQS long poll and job processing, both of which take the same signal.
 */
export async function runWorker({ signal, logger }: WorkerDeps): Promise<void> {
	logger.info("worker started");
	while (!signal.aborted) {
		logger.debug("worker idle");
		await waitUnlessAborted(IDLE_INTERVAL_MS, signal);
	}
	logger.info("worker stopped");
}

/** Waits `ms`, or resolves early when `signal` aborts. Any other failure is rethrown. */
async function waitUnlessAborted(ms: number, signal: AbortSignal): Promise<void> {
	try {
		await sleep(ms, undefined, { signal });
	} catch (error) {
		if (!signal.aborted) {
			throw error;
		}
	}
}
