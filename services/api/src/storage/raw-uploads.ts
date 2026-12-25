import {
	AbortMultipartUploadCommand,
	CompleteMultipartUploadCommand,
	CreateMultipartUploadCommand,
	ListPartsCommand,
	NoSuchUpload,
	S3Client,
	UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { PRESIGN_TTL_SECONDS } from "@bbdmux/shared";

/** A part as S3 holds it. `etag` is what `complete` needs back. */
export interface UploadedPart {
	partNumber: number;
	sizeBytes: number;
	etag: string;
}

export type ListPartsResult = { kind: "parts"; parts: UploadedPart[] } | { kind: "no-such-upload" };

export type CompleteResult = { kind: "completed" } | { kind: "no-such-upload" };

/**
 * Every S3 call the upload flow makes, on the raw bucket. `no-such-upload` (the upload was
 * completed, aborted or expired) is the one expected failure; anything else throws.
 * Routes depend on this interface, so their tests use the fake in `testing/raw-uploads.ts`.
 */
export interface RawUploads {
	/** Starts a multipart upload and returns its upload ID. */
	start(key: string, contentType: string): Promise<string>;
	/** A `PUT` URL for one part that expires after `PRESIGN_TTL_SECONDS` and only accepts a body of exactly `sizeBytes`. */
	presignPart(part: {
		key: string;
		uploadId: string;
		partNumber: number;
		sizeBytes: number;
	}): Promise<string>;
	listParts(key: string, uploadId: string): Promise<ListPartsResult>;
	complete(key: string, uploadId: string, parts: readonly UploadedPart[]): Promise<CompleteResult>;
	abort(key: string, uploadId: string): Promise<void>;
}

export function createS3RawUploads({
	bucket,
	region,
}: {
	bucket: string;
	region: string;
}): RawUploads {
	// Credentials come from the default chain: AWS_PROFILE locally, the task role on ECS.
	// Checksums only when S3 requires them: by default the SDK puts a CRC32 of the (empty)
	// command body into presigned URLs, and S3 would then reject every real part upload.
	const s3 = new S3Client({ region, requestChecksumCalculation: "WHEN_REQUIRED" });

	return {
		async start(key, contentType) {
			const output = await s3.send(
				new CreateMultipartUploadCommand({ Bucket: bucket, Key: key, ContentType: contentType }),
			);
			if (output.UploadId === undefined) {
				throw new Error(`CreateMultipartUpload for ${key} returned no UploadId`);
			}
			return output.UploadId;
		},

		presignPart({ key, uploadId, partNumber, sizeBytes }) {
			// `ContentLength` becomes a signed `content-length` header, so S3 rejects a body of
			// any other size with 403 (TDD §10). Presigning is local: no network call.
			const command = new UploadPartCommand({
				Bucket: bucket,
				Key: key,
				UploadId: uploadId,
				PartNumber: partNumber,
				ContentLength: sizeBytes,
			});
			return getSignedUrl(s3, command, { expiresIn: PRESIGN_TTL_SECONDS });
		},

		async listParts(key, uploadId) {
			try {
				const output = await s3.send(
					new ListPartsCommand({ Bucket: bucket, Key: key, UploadId: uploadId }),
				);
				// One page holds 1,000 parts and we never have more than MAX_PARTS, so a truncated
				// list means something is badly wrong; a partial list must not pass as complete.
				if (output.IsTruncated === true) {
					throw new Error(`ListParts for ${key} was truncated`);
				}
				return {
					kind: "parts",
					parts: (output.Parts ?? []).map((part) => toUploadedPart(key, part)),
				};
			} catch (error) {
				if (error instanceof NoSuchUpload) return { kind: "no-such-upload" };
				throw error;
			}
		},

		async complete(key, uploadId, parts) {
			try {
				await s3.send(
					new CompleteMultipartUploadCommand({
						Bucket: bucket,
						Key: key,
						UploadId: uploadId,
						MultipartUpload: {
							Parts: parts.map((part) => ({ PartNumber: part.partNumber, ETag: part.etag })),
						},
					}),
				);
				return { kind: "completed" };
			} catch (error) {
				if (error instanceof NoSuchUpload) return { kind: "no-such-upload" };
				throw error;
			}
		},

		async abort(key, uploadId) {
			await s3.send(
				new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId }),
			);
		},
	};
}

/** S3 types every field as optional; a listed part always has all three. */
function toUploadedPart(
	key: string,
	part: { PartNumber?: number; Size?: number; ETag?: string },
): UploadedPart {
	if (part.PartNumber === undefined || part.Size === undefined || part.ETag === undefined) {
		throw new Error(`ListParts for ${key} returned a part without number, size or ETag`);
	}
	return { partNumber: part.PartNumber, sizeBytes: part.Size, etag: part.ETag };
}
