import type { Db } from "@bbdmux/db";
import type { Logger } from "@bbdmux/shared/node";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import type { IdTokenVerifier } from "./middleware/auth";
import { signedIn } from "./middleware/current-user";
import { handleError, notFound } from "./middleware/error-handler";
import { requestLogger } from "./middleware/request-logger";
import { healthRoutes } from "./routes/health";
import { meRoutes } from "./routes/me";

export interface AppDeps {
	logger: Logger;
	corsAllowedOrigins: readonly string[];
	/** `/healthz` must never touch it, so liveness doesn't depend on the database. */
	db: Db;
	verifier: IdTokenVerifier;
}

/** Builds the Express app without listening, so tests can drive it directly. */
export function createApp({ logger, corsAllowedOrigins, db, verifier }: AppDeps): Express {
	const app = express();

	app.disable("x-powered-by");
	app.set("trust proxy", 1);

	app.use(requestLogger(logger));
	app.use(helmet());
	app.use(cors({ origin: [...corsAllowedOrigins] }));
	app.use(express.json({ limit: "16kb" }));

	app.use(healthRoutes());
	const authenticated = signedIn({ verifier, db });
	app.use("/v1", meRoutes(authenticated));

	app.use(notFound);
	app.use(handleError);

	return app;
}
