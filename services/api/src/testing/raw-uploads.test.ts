import { describe, expect, it } from "vitest";
import { createFakeRawUploads } from "./raw-uploads";

// Tasks 4.3 and 4.5 rely on the fake behaving like S3 for these cases.
describe("createFakeRawUploads", () => {
	it("lists uploaded parts in part order", async () => {
		const fake = createFakeRawUploads();
		const uploadId = await fake.start("raw/a/source", "video/mp4");
		fake.uploadPart(uploadId, 2, 10);
		fake.uploadPart(uploadId, 1, 20);

		const listed = await fake.listParts("raw/a/source", uploadId);
		expect(listed).toEqual({
			kind: "parts",
			parts: [
				{ partNumber: 1, sizeBytes: 20, etag: '"etag-1"' },
				{ partNumber: 2, sizeBytes: 10, etag: '"etag-2"' },
			],
		});
	});

	it("forgets an upload once completed, like S3", async () => {
		const fake = createFakeRawUploads();
		const uploadId = await fake.start("raw/a/source", "video/mp4");

		expect(await fake.complete("raw/a/source", uploadId, [])).toEqual({ kind: "completed" });
		expect(await fake.complete("raw/a/source", uploadId, [])).toEqual({ kind: "no-such-upload" });
		expect(await fake.listParts("raw/a/source", uploadId)).toEqual({ kind: "no-such-upload" });
	});

	it("forgets an aborted upload and records every call", async () => {
		const fake = createFakeRawUploads();
		const uploadId = await fake.start("raw/a/source", "video/mp4");
		await fake.abort("raw/a/source", uploadId);

		expect(await fake.listParts("raw/a/source", uploadId)).toEqual({ kind: "no-such-upload" });
		expect(fake.calls).toEqual([
			{ op: "start", key: "raw/a/source", contentType: "video/mp4", uploadId },
			{ op: "abort", key: "raw/a/source", uploadId },
		]);
	});

	it("treats an upload ID used with another key as unknown", async () => {
		const fake = createFakeRawUploads();
		const uploadId = await fake.start("raw/a/source", "video/mp4");

		expect(await fake.listParts("raw/b/source", uploadId)).toEqual({ kind: "no-such-upload" });
	});
});
