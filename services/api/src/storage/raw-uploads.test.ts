import { PRESIGN_TTL_SECONDS } from "@bbdmux/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createS3RawUploads } from "./raw-uploads";

describe("createS3RawUploads presignPart", () => {
	// Static fake credentials through the env, the first link of the SDK's default chain.
	// Presigning is local, so nothing here reaches AWS.
	beforeEach(() => {
		vi.stubEnv("AWS_ACCESS_KEY_ID", "AKIAIOSFODNN7EXAMPLE");
		vi.stubEnv("AWS_SECRET_ACCESS_KEY", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY");
		vi.stubEnv("AWS_SESSION_TOKEN", "");
		vi.stubEnv("AWS_PROFILE", "");
	});
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	async function presign() {
		const uploads = createS3RawUploads({ bucket: "bbdmux-unit-raw", region: "us-east-1" });
		const url = await uploads.presignPart({
			key: "raw/0190a3c4-7b2e-7c1d-9f00-1a2b3c4d5e6f/source",
			uploadId: "upload-123",
			partNumber: 2,
			sizeBytes: 5_242_880,
		});
		return new URL(url);
	}

	it("expires after PRESIGN_TTL_SECONDS (15 minutes)", async () => {
		const url = await presign();
		expect(PRESIGN_TTL_SECONDS).toBe(900);
		expect(url.searchParams.get("X-Amz-Expires")).toBe("900");
	});

	it("signs content-length, so S3 rejects a body of any other size", async () => {
		const url = await presign();
		expect(url.searchParams.get("X-Amz-SignedHeaders")?.split(";")).toContain("content-length");
	});

	it("targets the part and upload on the raw bucket's regional endpoint", async () => {
		const url = await presign();
		expect(url.hostname).toBe("bbdmux-unit-raw.s3.us-east-1.amazonaws.com");
		expect(url.pathname).toBe("/raw/0190a3c4-7b2e-7c1d-9f00-1a2b3c4d5e6f/source");
		expect(url.searchParams.get("partNumber")).toBe("2");
		expect(url.searchParams.get("uploadId")).toBe("upload-123");
	});

	it("carries no SDK checksum, which would be for an empty body and fail every upload", async () => {
		const url = await presign();
		const checksumParams = [...url.searchParams.keys()].filter((key) =>
			key.toLowerCase().includes("checksum"),
		);
		expect(checksumParams).toEqual([]);
	});
});
