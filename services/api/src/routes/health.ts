import { Router } from "express";

/** Liveness for the load balancer. Touches no dependency, so a database outage can't fail it. */
export function healthRoutes(): Router {
	const router = Router();
	router.get("/healthz", (_req, res) => {
		res.json({ status: "ok" });
	});
	return router;
}
