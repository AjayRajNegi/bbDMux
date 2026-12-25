import type { ApiErrorCode, ApiErrorDetail } from "@bbdmux/shared";

// The only place a code becomes a status: `Record` makes `typecheck` fail when a code is
// added to the shared list without a status here.
export const ERROR_STATUS: Readonly<Record<ApiErrorCode, number>> = {
	BAD_REQUEST: 400,
	VALIDATION_FAILED: 400,
	UNAUTHORIZED: 401,
	FORBIDDEN: 403,
	NOT_FOUND: 404,
	CONFLICT: 409,
	PAYLOAD_TOO_LARGE: 413,
	RATE_LIMITED: 429,
	SERVICE_UNAVAILABLE: 503,
	INTERNAL: 500,
};

/**
 * An expected failure whose code, message and details are safe to send to the client.
 * Handlers throw it to hand a response to the error middleware.
 */
export class AppError extends Error {
	constructor(
		readonly code: ApiErrorCode,
		message: string,
		readonly details?: readonly ApiErrorDetail[],
	) {
		super(message);
		this.name = "AppError";
	}
}
