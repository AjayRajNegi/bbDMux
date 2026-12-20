import { randomUUID } from "node:crypto";
import type { Logger } from "@bbdmux/shared/node";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { handleError, notFound } from "./errors";

/** Everything the app needs from outside. Later modules add the database pool and S3 client. */
export interface AppDeps {
	logger: Logger;
	corsAllowedOrigins: readonly string[];
}

/** Builds the Express app without listening, so tests can drive it directly. */
export function createApp({ logger, corsAllowedOrigins }: AppDeps): Express {
	const app = express();

	app.disable("x-powered-by");
	// Exactly one proxy (the ALB) sits in front, so `req.ip` is the client, not the ALB.
	app.set("trust proxy", 1);

	app.use(
		pinoHttp({
			logger,
			genReqId: (_req, res) => {
				const id = randomUUID();
				res.setHeader("x-request-id", id);
				return id;
			},
			// The ALB probes every few seconds; logging each probe would drown real traffic.
			autoLogging: { ignore: (req) => req.url === "/healthz" },
		}),
	);
	app.use(helmet());
	app.use(cors({ origin: [...corsAllowedOrigins] }));
	app.use(express.json({ limit: "16kb" }));

	app.get("/healthz", (_req, res) => {
		res.json({ status: "ok" });
	});
	app.use("/v1", express.Router());

	app.use(notFound);
	app.use(handleError);

	return app;
}
