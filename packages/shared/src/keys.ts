import type { LadderRungName } from "./ladder";

const RAW_PREFIX = "raw/";
const HLS_PREFIX = "hls/";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const RAW_SOURCE_KEY = new RegExp(`^${RAW_PREFIX}(${UUID})/source$`, "i");

/** Key of the original upload in the raw bucket: `raw/{videoId}/source`. */
export function rawSourceKey(videoId: string): string {
	return `${RAW_PREFIX}${videoId}/source`;
}

/**
 * Extracts the video ID from a raw source key, or returns `null` for any key
 * that is not exactly `raw/{uuid}/source`. The worker relies on this to ignore
 * stray objects. It does not URL-decode: S3 event keys are decoded by the caller.
 */
export function parseVideoIdFromRawKey(key: string): string | null {
	return RAW_SOURCE_KEY.exec(key)?.[1] ?? null;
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
export function hlsVariantPlaylistKey(videoId: string, rung: LadderRungName): string {
	return `${hlsPrefix(videoId)}${rung}/index.m3u8`;
}
