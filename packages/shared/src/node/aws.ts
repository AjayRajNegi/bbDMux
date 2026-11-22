/** S3 client options derived from the shared AWS endpoint setting. */
export interface S3ClientOptions {
	endpoint?: string;
	forcePathStyle: boolean;
}

/** SQS client options derived from the shared AWS endpoint setting. */
export interface SQSClientOptions {
	endpoint?: string;
}

/**
 * Returns the endpoint and path-style settings an S3 client should use.
 *
 * A custom endpoint (LocalStack in development, R2 for delivery) requires
 * path-style addressing. In AWS the endpoint is left unset so the SDK resolves
 * the regional endpoint itself.
 */
export function s3ClientOptions(endpointUrl?: string): S3ClientOptions {
	if (!endpointUrl) {
		return { forcePathStyle: false };
	}

	return { endpoint: endpointUrl, forcePathStyle: true };
}

/** Returns the endpoint an SQS client should use. */
export function sqsClientOptions(endpointUrl?: string): SQSClientOptions {
	return endpointUrl ? { endpoint: endpointUrl } : {};
}
