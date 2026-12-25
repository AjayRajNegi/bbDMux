import type { FeedCursor } from "@bbdmux/db";
import { z } from "zod";

// What a cursor holds. `createdAt` is epoch milliseconds: `created_at` is stored to the
// millisecond, so this matches it exactly, with no time zone or date parsing involved.
// The bounds are those of a JavaScript `Date`, so decoding never yields an invalid date.
const cursorSchema = z.strictObject({
	createdAt: z.int().min(0).max(8_640_000_000_000_000),
	id: z.uuid(),
});

/**
 * Opaque to clients, so its contents can change later without breaking them. Base64url
 * is for that, not for secrecy: anyone can decode it, which is why `decodeCursor` trusts
 * nothing.
 */
export function encodeCursor(cursor: FeedCursor): string {
	const json = JSON.stringify({ createdAt: cursor.createdAt.getTime(), id: cursor.id });
	return Buffer.from(json, "utf8").toString("base64url");
}

/** The cursor `encodeCursor` made, or null for anything else. */
export function decodeCursor(value: string): FeedCursor | null {
	const parsed = cursorSchema.safeParse(
		parseJson(Buffer.from(value, "base64url").toString("utf8")),
	);
	if (!parsed.success) {
		return null;
	}
	return { createdAt: new Date(parsed.data.createdAt), id: parsed.data.id };
}

// A client-supplied string that isn't JSON is an expected failure, not an exception:
// `undefined` then fails the schema like any other wrong shape.
function parseJson(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}
