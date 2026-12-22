import type { Express } from "express";

export interface TestServer {
	baseUrl: string;
	close: () => Promise<void>;
}

/** Starts `app` on a free port, so tests make real HTTP requests without colliding. */
export async function startServer(app: Express): Promise<TestServer> {
	// Port 0 lets the OS pick a free port, so parallel test runs never collide.
	const server = app.listen(0);
	await new Promise<void>((resolve, reject) => {
		server.once("listening", resolve);
		server.once("error", reject);
	});

	const address = server.address();
	// A TCP server reports an object; a string or null would mean a pipe or a closed server.
	if (address === null || typeof address === "string") {
		throw new Error(`Expected a TCP address, got ${String(address)}`);
	}

	return {
		baseUrl: `http://127.0.0.1:${String(address.port)}`,
		close: () =>
			new Promise<void>((resolve, reject) => {
				server.close((error) => (error ? reject(error) : resolve()));
			}),
	};
}
