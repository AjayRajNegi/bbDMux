import type { ErrorRequestHandler, RequestHandler } from "express";

/** Every error code the API can return. Later modules add their own codes here. */
export type ErrorCode = "BAD_REQUEST" | "NOT_FOUND" | "PAYLOAD_TOO_LARGE" | "INTERNAL";

/** An expected failure whose status, code and message are safe to send to the client. */
export class AppError extends Error {
	constructor(
		readonly status: number,
		readonly code: ErrorCode,
		message: string,
	) {
		super(message);
		this.name = "AppError";
	}
}

export const notFound: RequestHandler = (req) => {
	throw new AppError(404, "NOT_FOUND", `No route for ${req.method} ${req.path}`);
};

export const handleError: ErrorRequestHandler = (error: unknown, req, res, next) => {
	// The response is already streaming; Express's default handler closes the connection.
	if (res.headersSent) {
		next(error);
		return;
	}

	const known = toAppError(error);
	if (known) {
		res.status(known.status).json({ error: { code: known.code, message: known.message } });
		return;
	}

	req.log.error({ err: error }, "unhandled error");
	res.status(500).json({ error: { code: "INTERNAL", message: "Internal server error" } });
};

/**
 * Maps expected failures to an `AppError`. Besides our own errors, that includes the
 * client errors `express.json()` raises for malformed or oversized bodies, which would
 * otherwise surface as a 500.
 */
function toAppError(error: unknown): AppError | null {
	if (error instanceof AppError) {
		return error;
	}

	const status = bodyParserStatus(error);
	switch (status) {
		case 400:
			return new AppError(400, "BAD_REQUEST", "Malformed JSON body");
		case 413:
			return new AppError(413, "PAYLOAD_TOO_LARGE", "Request body too large");
		case null:
			return null;
	}
}

/** The status of an error thrown by body-parser (`type` starts with "entity."), else `null`. */
function bodyParserStatus(error: unknown): 400 | 413 | null {
	if (typeof error !== "object" || error === null || !("type" in error) || !("status" in error)) {
		return null;
	}
	if (error.type === "entity.parse.failed") {
		return 400;
	}
	if (error.type === "entity.too.large") {
		return 413;
	}
	return null;
}
