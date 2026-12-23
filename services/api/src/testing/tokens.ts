import { generateKeyPairSync, type KeyObject, sign } from "node:crypto";
import type { Fetcher } from "aws-jwt-verify/https";

export const TEST_USER_POOL_ID = "us-east-1_TestPool1";
export const TEST_CLIENT_ID = "test-client-id";
export const TEST_ISSUER = `https://cognito-idp.us-east-1.amazonaws.com/${TEST_USER_POOL_ID}`;
const KID = "test-key-1";

type Claims = Record<string, unknown>;

export interface TestIssuer {
	/** Serves this issuer's JWKS to the verifier, so tests never touch the network. */
	fetcher: Fetcher;
	/** A valid Cognito ID token for `sub`, with `overrides` merged over its claims. */
	idToken: (overrides?: Claims) => string;
	/** Signs `claims` with another key under the same `kid`: a forged signature. */
	forgedToken: (claims?: Claims) => string;
}

/** A stand-in for a Cognito user pool: an RSA key pair, its JWKS and a token signer. */
export function createTestIssuer(): TestIssuer {
	const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
	const otherKey = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
	const jwks = {
		keys: [{ ...publicKey.export({ format: "jwk" }), kid: KID, alg: "RS256", use: "sig" }],
	};

	const idToken = (overrides: Claims = {}) =>
		signJwt({ ...idTokenClaims(), ...overrides }, privateKey);
	return {
		fetcher: { fetch: () => new Response(JSON.stringify(jwks)).arrayBuffer() },
		idToken,
		forgedToken: (claims = {}) => signJwt({ ...idTokenClaims(), ...claims }, otherKey),
	};
}

function idTokenClaims(): Claims {
	const now = Math.floor(Date.now() / 1000);
	return {
		sub: "6f1c2d3e-0000-4000-8000-000000000001",
		email: "viewer@example.com",
		email_verified: true,
		name: "Test Viewer",
		iss: TEST_ISSUER,
		aud: TEST_CLIENT_ID,
		token_use: "id",
		auth_time: now,
		iat: now,
		exp: now + 3600,
	};
}

function signJwt(claims: Claims, key: KeyObject): string {
	const header = base64url({ alg: "RS256", kid: KID, typ: "JWT" });
	const payload = base64url(claims);
	const signature = sign("sha256", Buffer.from(`${header}.${payload}`), key).toString("base64url");
	return `${header}.${payload}.${signature}`;
}

function base64url(value: object): string {
	return Buffer.from(JSON.stringify(value)).toString("base64url");
}
