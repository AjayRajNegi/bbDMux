import { randomUUID } from "node:crypto";
import type { Logger } from "@bbdmux/shared/node";
import type { Request } from "express";
import { pinoHttp } from "pino-http";

/**
 * One log line per request, with a request id that is also sent as `x-request-id`.
 * Unexpected errors are logged on this line too (the error handler sets `res.err`),
 * so a failed request is one `error` line, not two.
 */
export function requestLogger(logger: Logger) {
	return pinoHttp({
		logger,
		genReqId: (_req, res) => {
			const id = randomUUID();
			res.setHeader("x-request-id", id);
			return id;
		},
		customLogLevel: (_req, res, error) =>
			error !== undefined || res.statusCode >= 500 ? "error" : "info",
		autoLogging: { ignore: (req) => req.url === "/healthz" },
	});
}

/** The id `requestLogger` gave this request. */
export function requestId(req: Request): string {
	// pino-http types the id as `string | number | object`, but `genReqId` above always
	// returns a UUID string; stringify anything else rather than lose it.
	return typeof req.id === "string" ? req.id : JSON.stringify(req.id);
}
