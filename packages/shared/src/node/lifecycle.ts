import type { Logger } from "pino";

/**
 * Logs crashes as JSON and exits with code 1. Without this, Node prints a plain-text
 * stack trace that the log pipeline cannot parse.
 */
export function exitOnCrash(logger: Logger): void {
	process.on("uncaughtException", (error) => {
		logger.fatal({ err: error }, "uncaught exception");
		process.exit(1);
	});
	process.on("unhandledRejection", (reason) => {
		logger.fatal({ err: reason }, "unhandled rejection");
		process.exit(1);
	});
}

/**
 * On the first SIGTERM or SIGINT, runs `stop` and exits with 0 if it finishes within
 * `timeoutMs`, otherwise 1. A second signal forces an immediate exit, so a stuck
 * shutdown can always be interrupted with another Ctrl+C.
 */
export function stopOnSignal(logger: Logger, timeoutMs: number, stop: () => Promise<void>): void {
	let stopping = false;

	const onSignal = (signal: NodeJS.Signals): void => {
		if (stopping) {
			logger.warn({ signal }, "second signal received, forcing exit");
			process.exit(1);
		}
		stopping = true;
		logger.info({ signal, timeoutMs }, "shutting down");

		setTimeout(() => {
			logger.error({ timeoutMs }, "shutdown timed out");
			process.exit(1);
		}, timeoutMs).unref();

		stop().then(
			() => {
				logger.info("shutdown complete");
				process.exit(0);
			},
			(error: unknown) => {
				logger.error({ err: error }, "shutdown failed");
				process.exit(1);
			},
		);
	};

	process.on("SIGTERM", onSignal);
	process.on("SIGINT", onSignal);
}
