import { createLogger, exitOnCrash, stopOnSignal } from "@bbdmux/shared/node";
import { createApp } from "./app";
import { config } from "./config";

// Above the ALB idle timeout (60 s): the ALB must close idle connections before Node does,
// or it reuses a socket Node just closed and returns a 502.
const KEEP_ALIVE_TIMEOUT_MS = 65_000;
const SHUTDOWN_TIMEOUT_MS = 10_000;

const logger = createLogger("api", config.LOG_LEVEL);
exitOnCrash(logger);

const app = createApp({ logger, corsAllowedOrigins: config.CORS_ALLOWED_ORIGINS });

const server = app.listen(config.PORT, (error) => {
	if (error) {
		logger.fatal({ err: error, port: config.PORT }, "failed to start");
		process.exit(1);
	}
	logger.info({ port: config.PORT }, "listening");
});
server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS;
server.headersTimeout = KEEP_ALIVE_TIMEOUT_MS + 1_000;

// `close` stops accepting connections and resolves once in-flight requests have finished.
stopOnSignal(logger, SHUTDOWN_TIMEOUT_MS, () => {
	return new Promise((resolve, reject) => {
		server.close((error) => (error ? reject(error) : resolve()));
	});
});
