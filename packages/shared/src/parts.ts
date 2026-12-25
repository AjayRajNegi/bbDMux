import { MAX_UPLOAD_BYTES, PART_SIZE_BYTES } from "./limits";

/** One part of a multipart upload, as the API presigns it and expects to find it in S3. */
export interface PlannedPart {
	partNumber: number;
	sizeBytes: number;
}

/**
 * Splits a declared upload size into S3 parts: full `PART_SIZE_BYTES` parts, then the
 * remainder. The single source of the part layout, used to presign the parts and to check
 * them at completion. Callers validate the size first, so a bad one here is a bug.
 */
export function planParts(sizeBytes: number): PlannedPart[] {
	if (!Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_UPLOAD_BYTES) {
		throw new Error(`planParts: size ${sizeBytes} is outside 1..${MAX_UPLOAD_BYTES} bytes`);
	}
	const count = Math.ceil(sizeBytes / PART_SIZE_BYTES);
	return Array.from({ length: count }, (_, index) => ({
		partNumber: index + 1,
		sizeBytes: Math.min(PART_SIZE_BYTES, sizeBytes - index * PART_SIZE_BYTES),
	}));
}
