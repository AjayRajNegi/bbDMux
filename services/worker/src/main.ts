import { createLogger, exitOnCrash, stopOnSignal } from "@bbdmux/shared/node";
import { config } from "./config";
import { runWorker } from "./worker";

// Below Fargate's default 30 s stop timeout, so we exit before ECS sends SIGKILL.
const SHUTDOWN_TIMEOUT_MS = 25_000;

const logger = createLogger("worker", config.LOG_LEVEL);
exitOnCrash(logger);

const controller = new AbortController();
const running = runWorker({ signal: controller.signal, logger });

// Aborting abandons the current message instead of finishing it: it is not deleted,
// so SQS makes it visible again after the visibility timeout and another task retries it.
stopOnSignal(logger, SHUTDOWN_TIMEOUT_MS, async () => {
	controller.abort();
	await running;
});

await running;
