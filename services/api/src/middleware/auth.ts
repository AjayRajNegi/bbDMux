import { CognitoJwtVerifier } from "aws-jwt-verify";
import {
	CognitoJwtInvalidClientIdError,
	CognitoJwtInvalidTokenUseError,
	FetchError,
	JwkInvalidKtyError,
	JwkInvalidUseError,
	JwksValidationError,
	JwkValidationError,
	JwtExpiredError,
	JwtInvalidAudienceError,
	JwtInvalidClaimError,
	JwtInvalidIssuerError,
	JwtInvalidSignatureAlgorithmError,
	JwtInvalidSignatureError,
	JwtParseError,
	JwtWithoutValidKidError,
	KidNotFoundInJwksError,
	ParameterValidationError,
	WaitPeriodNotYetEndedJwkError,
} from "aws-jwt-verify/error";
import type { Fetcher } from "aws-jwt-verify/https";
import { SimpleJwksCache } from "aws-jwt-verify/jwk";
import type { Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { AppError } from "../errors";

/** Who is calling, as verified from their Cognito ID token. */
export interface AuthIdentity {
	sub: string;
	email: string;
	name: string | null;
}

export type IdTokenVerifier = ReturnType<typeof createIdTokenVerifier>;

/**
 * Verifies Cognito ID tokens: signature against the pool's JWKS, issuer (from the pool ID,
 * which contains the region), audience (the client ID), `token_use` and expiry.
 *
 * ID tokens, not access tokens: only the ID token carries `email`, which the users row needs.
 * The JWKS is cached in memory; a token with an unknown `kid` triggers a refetch, at most
 * every 10 s, which is how Cognito key rotation is picked up.
 *
 * `fetcher` replaces the HTTPS client that downloads the JWKS; tests use it to serve their own.
 */
export function createIdTokenVerifier(props: {
	userPoolId: string;
	clientId: string;
	fetcher?: Fetcher;
}) {
	return CognitoJwtVerifier.create(
		{ userPoolId: props.userPoolId, clientId: props.clientId, tokenUse: "id" },
		props.fetcher === undefined
			? undefined
			: { jwksCache: new SimpleJwksCache({ fetcher: props.fetcher }) },
	);
}

// Written by `requireAuth`, read by `requireIdentity`. A WeakMap keeps the identity typed
// (`res.locals` is `any`) and private, and drops each entry with its request.
const identities = new WeakMap<Request, AuthIdentity>();

/** Rejects the request unless it carries a valid Cognito ID token as a bearer token. */
export function requireAuth(verifier: IdTokenVerifier): RequestHandler {
	return async (req, res, next) => {
		const token = bearerToken(req.headers.authorization);
		if (token === null) {
			throw unauthorized(res, "A bearer token is required");
		}

		const result = await verifyIdToken(verifier, token);
		switch (result.kind) {
			case "verified":
				identities.set(req, result.identity);
				next();
				return;
			case "rejected":
				req.log.info({ reason: result.reason }, "token rejected");
				throw unauthorized(res, "Invalid or expired token");
			case "missing-claims":
				// A genuine token without the claims we need: the app client's read attributes
				// are misconfigured (infra/terraform/modules/auth), not the caller's fault.
				req.log.warn({ sub: result.sub, issues: result.issues }, "token lacks identity claims");
				throw unauthorized(res, "Invalid or expired token");
			case "jwks-unavailable":
				// Our outage, not a bad token. `requestLogger` logs it at `error` with the request.
				res.err = result.error;
				throw new AppError("SERVICE_UNAVAILABLE", "Sign-in is temporarily unavailable");
		}
	};
}

/** The identity `requireAuth` verified for this request. */
export function requireIdentity(req: Request): AuthIdentity {
	const identity = identities.get(req);
	if (identity === undefined) {
		throw new Error("requireIdentity() called on a route without requireAuth()");
	}
	return identity;
}

// One token after the scheme, nothing else; an empty or missing token doesn't match.
const BEARER = /^Bearer +([^\s]+)$/i;

function bearerToken(header: string | undefined): string | null {
	return BEARER.exec(header ?? "")?.[1] ?? null;
}

function unauthorized(res: Response, message: string): AppError {
	res.setHeader("WWW-Authenticate", "Bearer");
	return new AppError("UNAUTHORIZED", message);
}

type Verification =
	| { kind: "verified"; identity: AuthIdentity }
	| { kind: "rejected"; reason: string }
	| { kind: "missing-claims"; sub: string; issues: string[] }
	| { kind: "jwks-unavailable"; error: Error };

// The library has already checked the signature and standard claims; these are the
// claims we read. `email` is required in the pool, so it is always present.
const identityClaimsSchema = z.object({
	sub: z.string().min(1),
	email: z.string().min(1),
	name: z.string().optional(),
});

async function verifyIdToken(verifier: IdTokenVerifier, token: string): Promise<Verification> {
	let payload: unknown;
	try {
		payload = await verifier.verify(token);
	} catch (error) {
		return classifyVerifyError(error);
	}

	const claims = identityClaimsSchema.safeParse(payload);
	if (!claims.success) {
		const sub =
			typeof payload === "object" && payload !== null && "sub" in payload ? payload.sub : null;
		const issues = claims.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
		return { kind: "missing-claims", sub: String(sub), issues };
	}
	const { sub, email, name } = claims.data;
	return { kind: "verified", identity: { sub, email, name: name ?? null } };
}

// Fixed reasons, not the library's messages: a parse error's message can quote part of the
// decoded token. Most specific first; `JwtInvalidClaimError` covers the remaining claims.
const REJECTION_REASONS: readonly [abstract new (...args: never[]) => Error, string][] = [
	[JwtExpiredError, "expired"],
	[JwtInvalidIssuerError, "wrong issuer"],
	// What a token from another user pool raises ("issuer not configured"). The library's
	// other uses of this class are bad verifier settings, which `create()` throws at startup.
	[ParameterValidationError, "wrong issuer"],
	[JwtInvalidAudienceError, "wrong audience"],
	[CognitoJwtInvalidClientIdError, "wrong audience"],
	[CognitoJwtInvalidTokenUseError, "wrong token_use"],
	[JwtInvalidSignatureError, "bad signature"],
	[JwtInvalidSignatureAlgorithmError, "bad signature"],
	[JwtParseError, "malformed"],
	[JwtWithoutValidKidError, "unknown signing key"],
	[KidNotFoundInJwksError, "unknown signing key"],
	// An unknown `kid` again within the refetch back-off: still an unknown key.
	[WaitPeriodNotYetEndedJwkError, "unknown signing key"],
	[JwtInvalidClaimError, "invalid claim"],
];

// Failures to get usable keys from Cognito: the network, or a JWKS we can't use.
const JWKS_ERRORS: readonly (new (...args: never[]) => Error)[] = [
	FetchError,
	JwksValidationError,
	JwkValidationError,
	JwkInvalidUseError,
	JwkInvalidKtyError,
];

function classifyVerifyError(error: unknown): Verification {
	const rejection = REJECTION_REASONS.find(([type]) => error instanceof type);
	if (rejection !== undefined) {
		return { kind: "rejected", reason: rejection[1] };
	}
	if (error instanceof Error && JWKS_ERRORS.some((type) => error instanceof type)) {
		return { kind: "jwks-unavailable", error };
	}
	// Anything else (a misconfigured verifier, a library bug) is unexpected: a 500, not a guess.
	throw error;
}
