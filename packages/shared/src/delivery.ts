/** Content types and cache headers for objects served from the CDN. */
export const HLS_PLAYLIST_CONTENT_TYPE = "application/vnd.apple.mpegurl";
export const HLS_SEGMENT_CONTENT_TYPE = "video/mp4";

export const HLS_PLAYLIST_CACHE_CONTROL = "public, max-age=300";
export const HLS_SEGMENT_CACHE_CONTROL = "public, max-age=31536000, immutable";
