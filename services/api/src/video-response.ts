import type { Video } from "@bbdmux/db";
import { playbackUrl, type VideoResponse } from "@bbdmux/shared";

/**
 * The public view of a video, for every endpoint that returns one. Built field by field,
 * never by spreading the row: owner, upload and storage fields stay server-side, and so
 * does a FAILED video's reason, which is raw worker output (paths, ffmpeg messages).
 * No `default`: a new status fails `typecheck` here until it is handled.
 */
export function toVideoResponse(video: Video, cdnBaseUrl: string): VideoResponse {
	const base = { id: video.id, title: video.title, createdAt: video.createdAt.toISOString() };
	switch (video.status) {
		case "PENDING_UPLOAD":
		case "PROCESSING":
		case "FAILED":
			return { ...base, status: video.status };
		case "READY":
			return {
				...base,
				status: video.status,
				playbackUrl: playbackUrl(cdnBaseUrl, video.hlsMasterKey),
				durationMs: video.durationMs,
				readyAt: video.readyAt.toISOString(),
			};
	}
}
