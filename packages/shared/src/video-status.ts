/** Video statuses, mirroring the PostgreSQL `video_status` enum. */
export const VideoStatus = {
	PENDING_UPLOAD: "PENDING_UPLOAD",
	PROCESSING: "PROCESSING",
	READY: "READY",
	FAILED: "FAILED",
} as const;

export type VideoStatus = (typeof VideoStatus)[keyof typeof VideoStatus];
