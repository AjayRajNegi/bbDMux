import type { Db } from "./client";

export interface User {
	id: string;
	cognitoSub: string;
	email: string;
	displayName: string | null;
	createdAt: Date;
}

export interface UpsertUserInput {
	cognitoSub: string;
	email: string;
	displayName: string | null;
}

/**
 * Returns the user for a Cognito identity, creating it on first sight (TDD ADR-5).
 * Later calls refresh `email`, because Cognito is the source of truth for it, and keep
 * `displayName`, which the user may have changed here.
 *
 * Prisma runs this as one native `INSERT ... ON CONFLICT DO UPDATE` (a single unique field
 * in `where`, the same value in `create`), so concurrent first requests cannot collide.
 */
export async function upsertUserByCognitoSub(db: Db, input: UpsertUserInput): Promise<User> {
	const row = await db.user.upsert({
		where: { cognitoSub: input.cognitoSub },
		create: input,
		update: { email: input.email },
	});
	return {
		id: row.id,
		cognitoSub: row.cognitoSub,
		email: row.email,
		displayName: row.displayName,
		createdAt: row.createdAt,
	};
}
