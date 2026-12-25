import { closeDb, createDb, databaseHost, pingDb } from "@bbdmux/db";
import { createLogger, exitOnCrash, stopOnSignal } from "@bbdmux/shared/node";
import { createApp } from "./app";
import { config } from "./config";
import { createIdTokenVerifier } from "./middleware/auth";
import { createS3RawUploads } from "./storage/raw-uploads";

// Above the ALB idle timeout (60 s): the ALB must close idle connections before Node does,
// or it reuses a socket Node just closed and returns a 502.
const KEEP_ALIVE_TIMEOUT_MS = 65_000;
const SHUTDOWN_TIMEOUT_MS = 10_000;
// A cold RDS instance on a 0.25 vCPU task can be slow to answer. If it takes longer than
// this, exit and let ECS restart the task instead of retrying forever in-process.
const DB_STARTUP_TIMEOUT_MS = 5_000;
// One API task serves concurrent requests, but each query is short. db.t4g.micro allows
// only ~80 connections in total, shared with the worker and migrations.
const DB_MAX_CONNECTIONS = 5;

const logger = createLogger("api", config.LOG_LEVEL);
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

// Fetch the pool's signing keys now, so a wrong pool ID or region fails the deploy
// instead of the first sign-in. The library times out after 3 s.
const verifier = createIdTokenVerifier({
	userPoolId: config.COGNITO_USER_POOL_ID,
	clientId: config.COGNITO_CLIENT_ID,
});
try {
	await verifier.hydrate();
} catch (error) {
	logger.fatal(
		{ err: error, userPoolId: config.COGNITO_USER_POOL_ID },
		"cannot fetch the Cognito signing keys",
	);
	process.exit(1);
}

// No startup check: the API may not read the bucket (TDD §10), so a wrong bucket name or
// missing permission shows up on the first upload, as an error in the logs.
const rawUploads = createS3RawUploads({ bucket: config.RAW_BUCKET, region: config.AWS_REGION });

const app = createApp({
	logger,
	corsAllowedOrigins: config.CORS_ALLOWED_ORIGINS,
	db,
	verifier,
	rawUploads,
	cdnBaseUrl: config.CDN_BASE_URL,
});

const server = app.listen(config.PORT, (error) => {
	if (error) {
		logger.fatal({ err: error, port: config.PORT }, "failed to start");
		process.exit(1);
	}
	logger.info({ port: config.PORT }, "listening");
});
server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS;
server.headersTimeout = KEEP_ALIVE_TIMEOUT_MS + 1_000;

stopOnSignal(logger, SHUTDOWN_TIMEOUT_MS, async () => {
	await new Promise<void>((resolve, reject) => {
		server.close((error) => (error ? reject(error) : resolve()));
	});
	await closeDb(db);
});
