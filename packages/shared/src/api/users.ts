import { z } from "zod";

/** `GET /v1/me`: the signed-in user. */
export const meResponseSchema = z.object({
	id: z.uuid(),
	email: z.string(),
	displayName: z.string().nullable(),
	// ISO-8601 over the wire; `new Date(createdAt)` restores it.
	createdAt: z.iso.datetime(),
});

export type MeResponse = z.infer<typeof meResponseSchema>;
