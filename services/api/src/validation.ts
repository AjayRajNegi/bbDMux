import type { ApiErrorDetail } from "@bbdmux/shared";
import type { Request } from "express";
import type { z } from "zod";
import { AppError } from "./errors";

// Plain functions called inside a handler, not middleware: the handler gets a typed local
// variable, and `Request` needs no declaration merging.

/**
 * Parses the JSON body. Write body schemas with `z.strictObject`, so a misspelled key is
 * rejected instead of silently dropped.
 */
export function parseBody<S extends z.ZodType>(schema: S, req: Request): z.output<S> {
	return parse(schema, req.body, "Invalid request body");
}

/**
 * Parses the query string. Values are strings (use `z.coerce` for numbers), and a repeated
 * key arrives as an array. Use the result: Express 5's `req.query` can't be reassigned.
 */
export function parseQuery<S extends z.ZodType>(schema: S, req: Request): z.output<S> {
	return parse(schema, req.query, "Invalid query parameters");
}

export function parseParams<S extends z.ZodType>(schema: S, req: Request): z.output<S> {
	return parse(schema, req.params, "Invalid path parameters");
}

function parse<S extends z.ZodType>(schema: S, input: unknown, message: string): z.output<S> {
	const result = schema.safeParse(input);
	if (result.success) {
		return result.data;
	}
	throw new AppError("VALIDATION_FAILED", message, result.error.issues.map(toDetail));
}

// Zod messages describe the rule, not the value, so they are safe to send. Never add the
// received value: a field could hold a token or an email.
function toDetail(issue: z.core.$ZodIssue): ApiErrorDetail {
	return { path: issue.path.map(String).join("."), message: issue.message };
}
