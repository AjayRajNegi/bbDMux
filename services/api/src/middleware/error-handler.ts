import type { ApiErrorResponse } from "@bbdmux/shared";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { AppError, ERROR_STATUS } from "../errors";
import { requestId } from "./request-logger";

export const notFound: RequestHandler = (req) => {
	throw new AppError("NOT_FOUND", `No route for ${req.method} ${req.path}`);
};

export const handleError: ErrorRequestHandler = (error: unknown, req, res, next) => {
	// The response is already streaming; Express's default handler closes the connection.
	if (res.headersSent) {
		next(error);
		return;
	}

	const known = error instanceof AppError ? error : bodyParserError(error);
	if (known === null) {
		// `requestLogger` logs the request with this error at `error` level when it finishes.
		res.err = error instanceof Error ? error : new Error("Non-Error thrown", { cause: error });
	}
	const appError = known ?? new AppError("INTERNAL", "Internal server error");

	const body: ApiErrorResponse = {
		error: {
			code: appError.code,
			message: appError.message,
			requestId: requestId(req),
			details: appError.details === undefined ? undefined : [...appError.details],
		},
	};
	res.status(ERROR_STATUS[appError.code]).json(body);
};

/**
 * The client errors `express.json()` raises for malformed or oversized bodies, which would
 * otherwise surface as a 500. body-parser marks them with a `type` starting with "entity.".
 */
function bodyParserError(error: unknown): AppError | null {
	if (typeof error !== "object" || error === null || !("type" in error)) {
		return null;
	}
	switch (error.type) {
		case "entity.parse.failed":
			return new AppError("BAD_REQUEST", "Malformed JSON body");
		case "entity.too.large":
			return new AppError("PAYLOAD_TOO_LARGE", "Request body too large");
		default:
			return null;
	}
}
