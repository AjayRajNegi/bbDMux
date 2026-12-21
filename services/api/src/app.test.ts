import type { Server } from "node:http";
import { closeDb, createDb } from "@bbdmux/db";
import { createLogger } from "@bbdmux/shared/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app";

describe("GET /healthz", () => {
	const logger = createLogger("api-test", "silent");
	// Nothing listens on port 1, so this stands in for a stopped database: liveness must
	// not depend on it. The pool connects lazily, so creating the client does no I/O.
	const db = createDb({
		databaseUrl: "postgresql://test:test@127.0.0.1:1/test",
		logger,
		maxConnections: 1,
	});
	let server: Server;
	let baseUrl: string;

	beforeAll(async () => {
		const app = createApp({ logger, corsAllowedOrigins: [], db });
		// Port 0 lets the OS pick a free port, so parallel test runs never collide.
		server = app.listen(0);
		await new Promise<void>((resolve, reject) => {
			server.once("listening", resolve);
			server.once("error", reject);
		});
		const address = server.address();
		// A TCP server reports an object; a string or null would mean a pipe or a closed server.
		if (address === null || typeof address === "string") {
			throw new Error(`Expected a TCP address, got ${String(address)}`);
		}
		baseUrl = `http://127.0.0.1:${String(address.port)}`;
	});

	afterAll(async () => {
		await new Promise<void>((resolve, reject) => {
			server.close((error) => (error ? reject(error) : resolve()));
		});
		await closeDb(db);
	});

	it("returns 200 and { status: ok } while the database is unreachable", async () => {
		const response = await fetch(`${baseUrl}/healthz`);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ status: "ok" });
	});
});
