import type { MeResponse } from "@bbdmux/shared";
import { Router } from "express";
import { requireUser, type SignedIn } from "../middleware/current-user";

/** `GET /v1/me`: who the token belongs to, for the web app and as an end-to-end auth check. */
export function meRoutes(signedIn: SignedIn): Router {
	const router = Router();
	router.get("/me", ...signedIn(), (req, res) => {
		const user = requireUser(req);
		// `cognitoSub` stays server-side: the client has no use for it.
		const body: MeResponse = {
			id: user.id,
			email: user.email,
			displayName: user.displayName,
			createdAt: user.createdAt.toISOString(),
		};
		res.json(body);
	});
	return router;
}
