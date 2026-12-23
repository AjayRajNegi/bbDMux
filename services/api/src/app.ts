import type { Db } from "@bbdmux/db";
import type { Logger } from "@bbdmux/shared/node";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import type { IdTokenVerifier } from "./middleware/auth";
import { handleError, notFound } from "./middleware/error-handler";
import { requestLogger } from "./middleware/request-logger";
import { healthRoutes } from "./routes/health";

export interface AppDeps {
	logger: Logger;
	corsAllowedOrigins: readonly string[];
	/** Unused until the authenticated routes (Task 3.5). `/healthz` must never touch it. */
	db: Db;
	/** Unused until the authenticated routes (Task 3.5), which pass it to `requireAuth`. */
	verifier: IdTokenVerifier;
}

/** Builds the Express app without listening, so tests can drive it directly. */
export function createApp({ logger, corsAllowedOrigins }: AppDeps): Express {
	const app = express();

	app.disable("x-powered-by");
	app.set("trust proxy", 1);

	app.use(requestLogger(logger));
	app.use(helmet());
	app.use(cors({ origin: [...corsAllowedOrigins] }));
	app.use(express.json({ limit: "16kb" }));

	app.use(healthRoutes());
	app.use("/v1", express.Router());

	app.use(notFound);
	app.use(handleError);

	return app;
}
