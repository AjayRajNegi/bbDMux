import { type Db, type User, upsertUserByCognitoSub } from "@bbdmux/db";
import type { Logger } from "@bbdmux/shared/node";
import type { Request, RequestHandler } from "express";
import { type IdTokenVerifier, requireAuth, requireIdentity } from "./auth";
import { userRateLimit } from "./rate-limit";

/**
 * Builds the middleware chain for routes that need a signed-in user: verify the token,
 * apply the per-user limit, run the route's own `beforeUser` handlers, then load the user.
 * The limits sit before the load so a flood of bad tokens never gets a key, and a user
 * over budget never reaches the database. Built once in `app.ts` (one limiter, one budget)
 * and called in each such route, so routes that don't match still fall through to the 404
 * instead of demanding a token.
 */
export type SignedIn = (...beforeUser: RequestHandler[]) => RequestHandler[];

export function signedIn(deps: { verifier: IdTokenVerifier; db: Db; logger: Logger }): SignedIn {
	const auth = requireAuth(deps.verifier);
	const limit = userRateLimit(deps.logger);
	const user = currentUser(deps.db);
	return (...beforeUser) => [auth, limit, ...beforeUser, user];
}

// Same pattern as the identity in `auth.ts`: typed, private, dropped with the request.
const users = new WeakMap<Request, User>();

/**
 * Creates the user on their first request and refreshes their email from Cognito on every
 * later one (TDD ADR-5). One `INSERT ... ON CONFLICT` per authenticated request: simple, and
 * race-safe for concurrent first requests. A database error here is ours, so it becomes a
 * 500 through the error handler, not a 401.
 */
function currentUser(db: Db): RequestHandler {
	return async (req, _res, next) => {
		const identity = requireIdentity(req);
		const user = await upsertUserByCognitoSub(db, {
			cognitoSub: identity.sub,
			email: identity.email,
			displayName: identity.name,
		});
		users.set(req, user);
		next();
	};
}

/** The user `signedIn` loaded for this request. */
export function requireUser(req: Request): User {
	const user = users.get(req);
	if (user === undefined) {
		throw new Error("requireUser() called on a route without signedIn()");
	}
	return user;
}
