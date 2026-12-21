import { createLogger } from "@bbdmux/shared/node";
import { describe, expect, it } from "vitest";
import { runWorker } from "./worker";

const logger = createLogger("worker-test", "silent");

describe("runWorker", () => {
	it("resolves at once when the signal is already aborted", async () => {
		await expect(runWorker({ signal: AbortSignal.abort(), logger })).resolves.toBeUndefined();
	});

	// The idle wait is 20 s, far above Vitest's 5 s timeout, so this only passes if
	// aborting cuts the wait short instead of waiting it out.
	it("stops during the idle wait when the signal aborts", async () => {
		const controller = new AbortController();
		const running = runWorker({ signal: controller.signal, logger });

		controller.abort();

		await expect(running).resolves.toBeUndefined();
	});
});
