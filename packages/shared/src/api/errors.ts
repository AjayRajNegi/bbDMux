import { z } from "zod";

/** Every error code the API returns. The web app switches on these, never on messages. */
export const API_ERROR_CODES = [
	"BAD_REQUEST",
	"VALIDATION_FAILED",
	"UNAUTHORIZED",
	"FORBIDDEN",
	"NOT_FOUND",
	"CONFLICT",
	"PAYLOAD_TOO_LARGE",
	"RATE_LIMITED",
	"SERVICE_UNAVAILABLE",
	"INTERNAL",
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/** One problem with one field of a request; `path` is dotted, `""` for the whole input. */
export const apiErrorDetailSchema = z.object({
	path: z.string(),
	message: z.string(),
});

export type ApiErrorDetail = z.infer<typeof apiErrorDetailSchema>;

/** The body of every non-2xx API response. */
export const apiErrorResponseSchema = z.object({
	error: z.object({
		code: z.enum(API_ERROR_CODES),
		message: z.string(),
		// Matches the `x-request-id` header, so a user can quote it and we can find the log line.
		requestId: z.string(),
		details: z.array(apiErrorDetailSchema).optional(),
	}),
});

export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;
