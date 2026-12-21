import { createLogger } from "@bbdmux/shared/node";
import { afterAll, describe, expect, it } from "vitest";
import { closeDb, createDb } from "./client";
import { markReady } from "./transitions";

// Nothing listens on port 1: if markReady touched the database, it would fail with a
// connection error instead of the validation error these tests expect.
const db = createDb({
	databaseUrl: "postgresql://test:test@127.0.0.1:1/test",
	logger: createLogger("db-test", "silent"),
	maxConnections: 1,
});

afterAll(async () => {
	await closeDb(db);
});

const ID = "0190a3c4-7b2e-7c1d-9f00-1a2b3c4d5e6f";
const VALID_OUTPUT = {
	durationMs: 2_000,
	sourceWidth: 1280,
	sourceHeight: 720,
	renditions: [{ name: "240p" as const, width: 426, height: 240, videoKbps: 400 }],
};

describe("markReady output validation", () => {
	it.each([
		["a zero duration", { ...VALID_OUTPUT, durationMs: 0 }],
		["a fractional duration", { ...VALID_OUTPUT, durationMs: 1.5 }],
		["a negative width", { ...VALID_OUTPUT, sourceWidth: -1 }],
		["a zero height", { ...VALID_OUTPUT, sourceHeight: 0 }],
		["no renditions", { ...VALID_OUTPUT, renditions: [] }],
	])("throws for %s before touching the database", async (_case, output) => {
		await expect(markReady(db, ID, output)).rejects.toThrow(
			`markReady(${ID}): invalid transcode output`,
		);
	});
});
