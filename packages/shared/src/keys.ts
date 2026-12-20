import type { LadderRungName } from "./ladder";

const RAW_PREFIX = "raw/";
const HLS_PREFIX = "hls/";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const RAW_SOURCE_KEY = new RegExp(`^${RAW_PREFIX}(${UUID})/source$`, "i");
const VIDEO_ID = new RegExp(`^${UUID}$`, "i");

export function isVideoId(value: string): boolean {
	return VIDEO_ID.test(value);
}

export function rawSourceKey(videoId: string): string {
	return `${RAW_PREFIX}${videoId}/source`;
}

export function parseVideoIdFromRawKey(key: string): string | null {
	// biome-ignore lint/suspicious/noUnnecessaryConditions: <suppress>
	return RAW_SOURCE_KEY.exec(key)?.[1] ?? null;
}

export function hlsPrefix(videoId: string): string {
	return `${HLS_PREFIX}${videoId}/`;
}

export function hlsMasterKey(videoId: string): string {
	return `${hlsPrefix(videoId)}master.m3u8`;
}

export function hlsVariantPlaylistKey(videoId: string, rung: LadderRungName): string {
	return `${hlsPrefix(videoId)}${rung}/index.m3u8`;
}
