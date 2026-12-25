import type { Db } from "@bbdmux/db";
import type { Logger } from "@bbdmux/shared/node";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import type { IdTokenVerifier } from "./middleware/auth";
import { signedIn } from "./middleware/current-user";
import { handleError, notFound } from "./middleware/error-handler";
import { ipRateLimit } from "./middleware/rate-limit";
import { requestLogger } from "./middleware/request-logger";
import { healthRoutes } from "./routes/health";
import { meRoutes } from "./routes/me";
import { videoRoutes } from "./routes/videos";
import type { RawUploads } from "./storage/raw-uploads";

export interface AppDeps {
	logger: Logger;
	corsAllowedOrigins: readonly string[];
	/** `/healthz` must never touch it, so liveness doesn't depend on the database. */
	db: Db;
	verifier: IdTokenVerifier;
	/** The raw bucket's multipart uploads, for the video routes. */
	rawUploads: RawUploads;
	/** Where `playbackUrl`s point: the CDN in front of the delivery bucket (TDD ADR-3). */
	cdnBaseUrl: string;
}

/** Builds the Express app without listening, so tests can drive it directly. */
export function createApp({
	logger,
	corsAllowedOrigins,
	db,
	verifier,
	rawUploads,
	cdnBaseUrl,
}: AppDeps): Express {
	const app = express();

	app.disable("x-powered-by");
	app.set("trust proxy", 1);

	app.use(requestLogger(logger));
	app.use(helmet());
	// Before the limiter, so a 429 still carries Access-Control-Allow-Origin and the browser
	// shows the web app the 429 instead of a CORS error. CORS only decides which pages may
	// read responses; auth is what protects the routes.
	app.use(
		cors({
			origin: [...corsAllowedOrigins],
			methods: ["GET", "POST"],
			allowedHeaders: ["Authorization", "Content-Type"],
			exposedHeaders: ["x-request-id", "Retry-After"],
			// Auth is a bearer header, never a cookie.
			credentials: false,
			// Ten minutes, so the browser doesn't preflight every upload call.
			maxAge: 600,
		}),
	);
	// Before body parsing, so a flood is turned away without parsing bodies. `/healthz` is
	// outside `/v1` on purpose: a limited health check would make ECS restart the task.
	app.use("/v1", ipRateLimit(logger));
	app.use(express.json({ limit: "16kb" }));

	app.use(healthRoutes());
	const authenticated = signedIn({ verifier, db, logger });
	app.use("/v1", meRoutes(authenticated));
	app.use("/v1", videoRoutes({ signedIn: authenticated, db, rawUploads, cdnBaseUrl, logger }));

	app.use(notFound);
	app.use(handleError);

	return app;
}
