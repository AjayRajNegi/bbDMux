/** Content types accepted for a source upload. */
export const ALLOWED_CONTENT_TYPES = ["video/mp4", "video/quicktime", "video/webm"] as const;

export type AllowedContentType = (typeof ALLOWED_CONTENT_TYPES)[number];
