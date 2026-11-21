export interface LadderRung {
	readonly name: string;
	readonly width: number;
	readonly height: number;
	readonly videoKbps: number;
	readonly audioKbps: number;
}

/**
 * Phase 1 bitrate ladder. A rung is only used when the source is tall enough;
 * the lowest rung is always included.
 */
export const LADDER = [
	{ name: "240p", width: 426, height: 240, videoKbps: 400, audioKbps: 64 },
	{ name: "480p", width: 854, height: 480, videoKbps: 1200, audioKbps: 96 },
	{ name: "720p", width: 1280, height: 720, videoKbps: 2800, audioKbps: 128 },
	{ name: "1080p", width: 1920, height: 1080, videoKbps: 5000, audioKbps: 128 },
] as const satisfies readonly LadderRung[];

export type LadderRungName = (typeof LADDER)[number]["name"];

/** Target HLS segment duration, in seconds. */
export const HLS_SEGMENT_SECONDS = 6;

/** Forced keyframe interval, in seconds, shared by every rendition. */
export const KEYFRAME_INTERVAL_SECONDS = 2;
