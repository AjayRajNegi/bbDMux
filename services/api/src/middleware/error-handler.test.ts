import { apiErrorResponseSchema } from "@bbdmux/shared";
import express from "express";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { AppError } from "../errors";
import { startServer, type TestServer } from "../testing/http";
import { handleError } from "./error-handler";
import { requestLogger } from "./request-logger";

const SECRET = "postgresql://bbdmux:hunter2@db.internal/bbdmux";
// pino writes one JSON object per line; `level` 50 is `error`.
const logLineSchema = z.looseObject({ level: z.number() });

describe("handleError", () => {
	const logLines: z.infer<typeof logLineSchema>[] = [];
	const logger = pino(
		{ level: "info" },
		{ write: (line: string) => logLines.push(logLineSchema.parse(JSON.parse(line))) },
	);
	let server: TestServer;

	beforeAll(async () => {
		const app = express();
		app.use(requestLogger(logger));
		app.get("/crash", () => {
			throw new Error(`connect failed: ${SECRET}`);
		});
		app.get("/invalid", () => {
			throw new AppError("VALIDATION_FAILED", "Invalid request", [
				{ path: "title", message: "Too short" },
			]);
		});
		app.use(handleError);
		server = await startServer(app);
	});

	afterAll(async () => {
		await server.close();
	});

	it("returns a fixed 500 INTERNAL without the error's message", async () => {
		const response = await fetch(`${server.baseUrl}/crash`);
		const text = await response.text();

		expect(response.status).toBe(500);
		expect(text).not.toContain("hunter2");
		const body = apiErrorResponseSchema.parse(JSON.parse(text));
		expect(body.error).toEqual({
			code: "INTERNAL",
			message: "Internal server error",
			requestId: response.headers.get("x-request-id"),
		});
	});

	it("logs an unexpected error once, at error level, with the request id", async () => {
		logLines.length = 0;
		const response = await fetch(`${server.baseUrl}/crash`);
		await response.text();
		const requestId = response.headers.get("x-request-id");

		const errorLines = logLines.filter((line) => line.level >= 50);
		expect(errorLines).toHaveLength(1);
		expect(errorLines[0]).toMatchObject({
			level: 50,
			req: { id: requestId },
			err: { message: `connect failed: ${SECRET}` },
		});
	});

	it("returns an AppError's status, code, message and details unchanged", async () => {
		const response = await fetch(`${server.baseUrl}/invalid`);

		expect(response.status).toBe(400);
		const body = apiErrorResponseSchema.parse(await response.json());
		expect(body.error).toEqual({
			code: "VALIDATION_FAILED",
			message: "Invalid request",
			requestId: response.headers.get("x-request-id"),
			details: [{ path: "title", message: "Too short" }],
		});
	});
});
