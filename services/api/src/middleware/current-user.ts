import { type Db, type User, upsertUserByCognitoSub } from "@bbdmux/db";
import type { Request, RequestHandler } from "express";
import { type IdTokenVerifier, requireAuth, requireIdentity } from "./auth";

/**
 * The middleware chain for routes that need a signed-in user: verify the token, then load
 * the user. Built once in `app.ts` and spread into each such route, so routes that don't
 * match still fall through to the 404 instead of demanding a token.
 */
export function signedIn(deps: { verifier: IdTokenVerifier; db: Db }): RequestHandler[] {
	return [requireAuth(deps.verifier), currentUser(deps.db)];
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
