const RAW_PREFIX = "raw/";
const HLS_PREFIX = "hls/";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Key of the original upload in the raw bucket: `raw/{videoId}/source`. */
export function rawSourceKey(videoId: string): string {
	return `${RAW_PREFIX}${videoId}/source`;
}

/**
 * Extracts the video ID from a raw source key.
 *
 * Returns `null` for any key that is not exactly `raw/{uuid}/source`. The
 * function does not URL-decode: S3 event keys are decoded by the caller.
 */
export function parseVideoIdFromRawKey(key: string): string | null {
	if (!key.startsWith(RAW_PREFIX)) {
		return null;
	}

	const segments = key.slice(RAW_PREFIX.length).split("/");
	if (segments.length !== 2) {
		return null;
	}

	const [videoId, filename] = segments;
	if (videoId === undefined || filename !== "source") {
		return null;
	}

	return UUID_PATTERN.test(videoId) ? videoId : null;
}

/** Prefix for every HLS object of a video: `hls/{videoId}/`. */
export function hlsPrefix(videoId: string): string {
	return `${HLS_PREFIX}${videoId}/`;
}

/** Master playlist key: `hls/{videoId}/master.m3u8`. */
export function hlsMasterKey(videoId: string): string {
	return `${hlsPrefix(videoId)}master.m3u8`;
}

/** Variant playlist key: `hls/{videoId}/{rung}/index.m3u8`. */
export function hlsVariantPlaylistKey(videoId: string, rung: string): string {
	return `${hlsPrefix(videoId)}${rung}/index.m3u8`;
}
