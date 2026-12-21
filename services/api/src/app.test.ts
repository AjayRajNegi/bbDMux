import type { Server } from "node:http";
import { createLogger } from "@bbdmux/shared/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app";

describe("GET /healthz", () => {
	let server: Server;
	let baseUrl: string;

	beforeAll(async () => {
		const app = createApp({ logger: createLogger("api-test", "silent"), corsAllowedOrigins: [] });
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
	});

	it("returns 200 and { status: ok }", async () => {
		const response = await fetch(`${baseUrl}/healthz`);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ status: "ok" });
	});
});
