// Public entry point of @bbdmux/db. Services import from here, never from `./generated`,
// so Prisma stays an implementation detail of this package.
export { type CreateDbOptions, closeDb, createDb, type Db, databaseHost, pingDb } from "./client";
export {
	MAX_FAILURE_REASON_LENGTH,
	type MarkFailedResult,
	type MarkReadyResult,
	markFailed,
	markReady,
	type StartProcessingResult,
	startProcessing,
	type TranscodeOutput,
} from "./transitions";
export { type UpsertUserInput, type User, upsertUserByCognitoSub } from "./users";
export type { ReadyVideo, Rendition, Video, VideoIn } from "./video-row";
export {
	type CreateVideoInput,
	createVideo,
	type FeedCursor,
	type FeedPage,
	findVideoById,
	listReadyVideos,
	type MarkUploadCompletedResult,
	markUploadCompleted,
} from "./videos";
