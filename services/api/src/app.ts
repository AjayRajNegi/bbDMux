import { randomUUID } from "node:crypto";
import type { Db } from "@bbdmux/db";
import type { Logger } from "@bbdmux/shared/node";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { handleError, notFound } from "./errors";

export interface AppDeps {
	logger: Logger;
	corsAllowedOrigins: readonly string[];
	/** Unused until the upload routes (Module 2). `/healthz` must never touch it. */
	db: Db;
}

/** Builds the Express app without listening, so tests can drive it directly. */
export function createApp({ logger, corsAllowedOrigins }: AppDeps): Express {
	const app = express();

	app.disable("x-powered-by");
	app.set("trust proxy", 1);

	app.use(
		pinoHttp({
			logger,
			genReqId: (_req, res) => {
				const id = randomUUID();
				res.setHeader("x-request-id", id);
				return id;
			},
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
