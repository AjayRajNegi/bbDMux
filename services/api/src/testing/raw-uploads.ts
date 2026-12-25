import type { RawUploads, UploadedPart } from "../storage/raw-uploads";

interface FakeUpload {
	key: string;
	parts: Map<number, UploadedPart>;
}

/** What the fake was asked to do, in order, for tests to assert on. */
export type FakeRawUploadsCall =
	| { op: "start"; key: string; contentType: string; uploadId: string }
	| { op: "complete"; key: string; uploadId: string; parts: UploadedPart[] }
	| { op: "abort"; key: string; uploadId: string };

export interface FakeRawUploads extends RawUploads {
	calls: FakeRawUploadsCall[];
	/** Pretends the browser `PUT` a part, as S3 would record it. */
	uploadPart(uploadId: string, partNumber: number, sizeBytes: number): void;
}

/**
 * An in-memory `RawUploads`: no network. Completing or aborting forgets the upload, so a
 * later `listParts` or `complete` returns `no-such-upload`, as real S3 does.
 */
export function createFakeRawUploads(): FakeRawUploads {
	const uploads = new Map<string, FakeUpload>();
	const calls: FakeRawUploadsCall[] = [];
	let nextId = 1;

	/** Removes the upload; false if there was none for this key. */
	function forget(key: string, uploadId: string): boolean {
		if (uploads.get(uploadId)?.key !== key) return false;
		return uploads.delete(uploadId);
	}

	return {
		calls,

		uploadPart(uploadId, partNumber, sizeBytes) {
			const upload = uploads.get(uploadId);
			if (upload === undefined) throw new Error(`fake: no upload ${uploadId}`);
			upload.parts.set(partNumber, { partNumber, sizeBytes, etag: `"etag-${partNumber}"` });
		},

		start(key, contentType) {
			const uploadId = `fake-upload-${nextId++}`;
			uploads.set(uploadId, { key, parts: new Map() });
			calls.push({ op: "start", key, contentType, uploadId });
			return Promise.resolve(uploadId);
		},

		presignPart({ key, uploadId, partNumber, sizeBytes }) {
			const url = new URL(`https://raw.fake-s3.test/${key}`);
			url.searchParams.set("uploadId", uploadId);
			url.searchParams.set("partNumber", String(partNumber));
			url.searchParams.set("contentLength", String(sizeBytes));
			return Promise.resolve(url.toString());
		},

		listParts(key, uploadId) {
			const upload = uploads.get(uploadId);
			if (upload?.key !== key) return Promise.resolve({ kind: "no-such-upload" });
			const parts = [...upload.parts.values()].sort((a, b) => a.partNumber - b.partNumber);
			return Promise.resolve({ kind: "parts", parts });
		},

		complete(key, uploadId, parts) {
			if (!forget(key, uploadId)) {
				return Promise.resolve({ kind: "no-such-upload" });
			}
			calls.push({ op: "complete", key, uploadId, parts: [...parts] });
			return Promise.resolve({ kind: "completed" });
		},

		abort(key, uploadId) {
			forget(key, uploadId);
			calls.push({ op: "abort", key, uploadId });
			return Promise.resolve();
		},
	};
}
