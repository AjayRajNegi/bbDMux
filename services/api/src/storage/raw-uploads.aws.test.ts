import { randomBytes, randomUUID } from "node:crypto";
import { PART_SIZE_BYTES, rawSourceKey } from "@bbdmux/shared";
import { describe, expect, it } from "vitest";
import { createS3RawUploads, type RawUploads } from "./raw-uploads";

// The `test` environment's raw bucket, never `dev`: a running dev worker would pick up
// these objects. Fail loudly instead of skipping, so a misconfigured run can't pass.
const bucket = process.env.TEST_RAW_BUCKET;
const region = process.env.AWS_REGION;
if (!bucket || !region) {
	throw new Error(
		"test:aws needs TEST_RAW_BUCKET (e.g. bbdmux-test-raw) and AWS_REGION, plus AWS_PROFILE " +
			"for a profile that can reach the test environment. See the README.",
	);
}
const uploads: RawUploads = createS3RawUploads({ bucket, region });

// Two parts: a full 5 MiB part (S3's minimum for a non-final part) and a short last one.
const PART_SIZES = [PART_SIZE_BYTES, 1_024];

async function startUpload() {
	const key = rawSourceKey(randomUUID());
	const uploadId = await uploads.start(key, "video/mp4");
	return { key, uploadId };
}

function put(url: string, body: Uint8Array): Promise<Response> {
	return fetch(url, { method: "PUT", body });
}

async function presignAndPut(key: string, uploadId: string, partNumber: number, size: number) {
	const url = await uploads.presignPart({ key, uploadId, partNumber, sizeBytes: size });
	return put(url, randomBytes(size));
}

describe("S3 raw uploads against the test bucket", () => {
	it("uploads two parts, lists them, completes, and then the upload is gone", async () => {
		const { key, uploadId } = await startUpload();
		for (const [index, size] of PART_SIZES.entries()) {
			const response = await presignAndPut(key, uploadId, index + 1, size);
			expect(response.status).toBe(200);
		}

		const listed = await uploads.listParts(key, uploadId);
		if (listed.kind !== "parts") throw new Error(`expected parts, got ${listed.kind}`);
		expect(listed.parts.map(({ partNumber, sizeBytes }) => ({ partNumber, sizeBytes }))).toEqual([
			{ partNumber: 1, sizeBytes: PART_SIZES[0] },
			{ partNumber: 2, sizeBytes: PART_SIZES[1] },
		]);

		expect(await uploads.complete(key, uploadId, listed.parts)).toEqual({ kind: "completed" });
		expect(await uploads.listParts(key, uploadId)).toEqual({ kind: "no-such-upload" });
		// S3 documents NoSuchUpload for a completed upload, but a repeat complete shortly after
		// may also succeed; Task 4.5 treats both as done, so either is correct here.
		const again = await uploads.complete(key, uploadId, listed.parts);
		expect(["no-such-upload", "completed"]).toContain(again.kind);
	});

	it("rejects a part whose body length differs from the signed size with 403", async () => {
		const { key, uploadId } = await startUpload();
		try {
			const url = await uploads.presignPart({ key, uploadId, partNumber: 1, sizeBytes: 1_024 });
			const response = await put(url, randomBytes(1_000));
			expect(response.status).toBe(403);
		} finally {
			await uploads.abort(key, uploadId);
		}
	});

	it("makes an aborted upload no-such-upload", async () => {
		const { key, uploadId } = await startUpload();
		await uploads.abort(key, uploadId);

		expect(await uploads.listParts(key, uploadId)).toEqual({ kind: "no-such-upload" });
	});
});
