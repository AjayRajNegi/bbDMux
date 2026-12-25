import type { Logger } from "@bbdmux/shared/node";
import type { RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { AppError } from "../errors";
import { requireIdentity } from "./auth";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/**
 * Generous enough for a busy page (a few requests per screen plus upload part calls), low
 * enough that one client can't monopolize the single API task. Behind a NAT several
 * people share an IP, which is why this sits well above the per-user limit.
 */
export const IP_LIMIT_PER_MINUTE = 300;

/** One person clicking around never gets near this; a script hammering with a token does. */
export const USER_LIMIT_PER_MINUTE = 60;

/**
 * Each `POST /v1/videos` starts a multipart upload and adds a row, and nothing cleans up an
 * upload that is never completed for a day. 20 an hour is far more than a person uploads,
 * and it caps what one account can leave behind well below the general per-user limit.
 */
export const UPLOAD_LIMIT_PER_HOUR = 20;

/**
 * Shared settings. The limiter sets `Retry-After` itself before calling `handler`, and the
 * error handler turns the AppError into the shared 429 body. `draft-8` headers are named
 * per policy and appended, so a request reports the budget of every limiter it passed.
 */
function limiter(logger: Logger, name: string, limit: number, windowMs: number) {
	return {
		windowMs,
		limit,
		standardHeaders: "draft-8" as const,
		legacyHeaders: false,
		identifier: name,
		// The library's config warnings go to our structured logs instead of the console.
		logger,
		handler: (_req, _res, next) => {
			next(new AppError("RATE_LIMITED", "Too many requests, try again later"));
		},
	} satisfies Parameters<typeof rateLimit>[0];
}

/**
 * Per client IP, for everything under `/v1`. The default key is `req.ip`, which with
 * `trust proxy` = 1 is the address the ALB saw (see the change report before changing it).
 */
export function ipRateLimit(logger: Logger): RequestHandler {
	return rateLimit(limiter(logger, "per-ip", IP_LIMIT_PER_MINUTE, MINUTE_MS));
}

/** Per signed-in user. Runs after `requireAuth`, so the key is a verified `sub`. */
export function userRateLimit(logger: Logger): RequestHandler {
	return rateLimit({
		...limiter(logger, "per-user", USER_LIMIT_PER_MINUTE, MINUTE_MS),
		keyGenerator: (req) => requireIdentity(req).sub,
	});
}

/** Per signed-in user, on `POST /v1/videos` only. Runs after `requireAuth`, like `userRateLimit`. */
export function uploadRateLimit(logger: Logger): RequestHandler {
	return rateLimit({
		...limiter(logger, "per-user-uploads", UPLOAD_LIMIT_PER_HOUR, HOUR_MS),
		keyGenerator: (req) => requireIdentity(req).sub,
	});
}
