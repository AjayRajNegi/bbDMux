/** Content types and cache headers for objects served from the CDN. */
export const HLS_PLAYLIST_CONTENT_TYPE = "application/vnd.apple.mpegurl";
export const HLS_SEGMENT_CONTENT_TYPE = "video/mp4";

export const HLS_PLAYLIST_CACHE_CONTROL = "public, max-age=300";
export const HLS_SEGMENT_CACHE_CONTROL = "public, max-age=31536000, immutable";

/**
 * The public URL of a delivery object, e.g. `playbackUrl(CDN_BASE_URL, hlsMasterKey(id))`.
 * Joined as strings with exactly one `/`, not with `new URL(key, base)`: that drops the
 * base's last path segment when it has no trailing slash (`https://cdn.example.com/media`).
 */
export function playbackUrl(cdnBaseUrl: string, key: string): string {
	return `${cdnBaseUrl.replace(/\/+$/, "")}/${key}`;
}
