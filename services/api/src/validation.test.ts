import { apiErrorResponseSchema, videoIdParamsSchema } from "@bbdmux/shared";
import { createLogger } from "@bbdmux/shared/node";
import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { handleError } from "./middleware/error-handler";
import { requestLogger } from "./middleware/request-logger";
import { startServer, type TestServer } from "./testing/http";
import { parseBody, parseParams, parseQuery } from "./validation";

const bodySchema = z.strictObject({
	title: z.string().min(1),
	sizeBytes: z.number().int().positive(),
});
const querySchema = z.object({ limit: z.coerce.number().int().positive() });

describe("request validation", () => {
	let server: TestServer;

	beforeAll(async () => {
		const app = express();
		app.use(requestLogger(createLogger("api-test", "silent")));
		app.use(express.json());
		app.post("/body", (req, res) => {
			const body = parseBody(bodySchema, req);
			res.json({ title: body.title, sizeBytes: body.sizeBytes });
		});
		app.get("/query", (req, res) => {
			const query = parseQuery(querySchema, req);
			// `typeof` proves the coercion ran: the raw value is the string "10".
			res.json({ limit: query.limit, type: typeof query.limit });
		});
		app.get("/videos/:id", (req, res) => {
			const params = parseParams(videoIdParamsSchema, req);
			res.json({ id: params.id });
		});
		app.use(handleError);
		server = await startServer(app);
	});

	afterAll(async () => {
		await server.close();
	});

	function postBody(body: string, contentType = "application/json"): Promise<Response> {
		return fetch(`${server.baseUrl}/body`, {
			method: "POST",
			headers: { "content-type": contentType },
			body,
		});
	}

	async function expectValidationFailed(response: Response) {
		expect(response.status).toBe(400);
		const body = apiErrorResponseSchema.parse(await response.json());
		expect(body.error.code).toBe("VALIDATION_FAILED");
		return body.error.details ?? [];
	}

	it("passes a valid body to the handler", async () => {
		const response = await postBody(JSON.stringify({ title: "Cat", sizeBytes: 1024 }));

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ title: "Cat", sizeBytes: 1024 });
	});

	it("passes a coerced query value to the handler", async () => {
		const response = await fetch(`${server.baseUrl}/query?limit=10`);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ limit: 10, type: "number" });
	});

	it("passes valid path params to the handler", async () => {
		const id = "0194f5c4-7b1e-7c3a-9d2f-1a2b3c4d5e6f";
		const response = await fetch(`${server.baseUrl}/videos/${id}`);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ id });
	});

	it("lists every invalid field, not just the first", async () => {
		const response = await postBody(JSON.stringify({ title: "", sizeBytes: -1 }));

		const details = await expectValidationFailed(response);
		expect(details.map((detail) => detail.path)).toEqual(["title", "sizeBytes"]);
	});

	it("rejects an unknown body key", async () => {
		const response = await postBody(JSON.stringify({ title: "Cat", sizeBytes: 1, sizebytes: 1 }));

		const details = await expectValidationFailed(response);
		expect(details).toHaveLength(1);
		expect(details[0]?.message).toContain("sizebytes");
	});

	it("rejects a missing body at the root instead of failing with a 500", async () => {
		const response = await postBody("title=Cat", "text/plain");

		const details = await expectValidationFailed(response);
		expect(details).toEqual([{ path: "", message: expect.any(String) }]);
	});

	it("rejects a repeated query parameter instead of picking one value", async () => {
		const response = await fetch(`${server.baseUrl}/query?limit=1&limit=2`);

		const details = await expectValidationFailed(response);
		expect(details.map((detail) => detail.path)).toEqual(["limit"]);
	});

	it("rejects a :id that isn't a video ID", async () => {
		const response = await fetch(`${server.baseUrl}/videos/not-a-uuid`);

		const details = await expectValidationFailed(response);
		expect(details.map((detail) => detail.path)).toEqual(["id"]);
	});

	it("never echoes the rejected value", async () => {
		const response = await postBody(JSON.stringify({ title: 42, sizeBytes: "secret-value" }));

		const text = await response.clone().text();
		await expectValidationFailed(response);
		expect(text).not.toContain("secret-value");
	});
});
