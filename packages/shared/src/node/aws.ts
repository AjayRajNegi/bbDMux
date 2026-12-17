/** Endpoint and addressing options for an S3-compatible client. */
export interface S3ClientOptions {
	endpoint?: string;
	forcePathStyle: boolean;
}

/**
 * Returns the endpoint and path-style settings an S3 client should use.
 *
 * The raw store is AWS S3: leave the endpoint unset and the SDK resolves the
 * regional endpoint itself. The delivery store is R2, which needs its own
 * endpoint (`https://<account-id>.r2.cloudflarestorage.com`) and path-style
 * addressing.
 */
export function s3ClientOptions(endpointUrl?: string): S3ClientOptions {
	if (!endpointUrl) {
		return { forcePathStyle: false };
	}

	return { endpoint: endpointUrl, forcePathStyle: true };
}
