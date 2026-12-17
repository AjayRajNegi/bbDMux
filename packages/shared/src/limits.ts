/** One mebibyte, in bytes. */
export const MIB = 1024 * 1024;

/** Phase 1 cap on the size of a single uploaded source file. */
export const MAX_UPLOAD_BYTES = 20 * MIB;

/** S3 minimum part size for every part except the last. */
export const PART_SIZE_BYTES = 5 * MIB;

/** Number of parts a maximum-size upload can require. */
export const MAX_PARTS = Math.ceil(MAX_UPLOAD_BYTES / PART_SIZE_BYTES);

/** Lifetime of a presigned upload-part URL. */
export const PRESIGN_TTL_SECONDS = 15 * 60;

export const TITLE_MIN_LENGTH = 1;
export const TITLE_MAX_LENGTH = 100;

/**
 * Default longest source duration the worker accepts, in seconds. The worker
 * can override it with the `MAX_DURATION_SECONDS` environment variable.
 */
export const DEFAULT_MAX_DURATION_SECONDS = 5 * 60;
