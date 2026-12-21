// Public entry point of @bbdmux/db. Services import from here, never from `./generated`,
// so Prisma stays an implementation detail of this package.
export { type CreateDbOptions, closeDb, createDb, type Db, databaseHost, pingDb } from "./client";
export { type UpsertUserInput, type User, upsertUserByCognitoSub } from "./users";
export type { ReadyVideo, Rendition, Video } from "./video-row";
export {
	type CreateVideoInput,
	createVideo,
	type FeedCursor,
	type FeedPage,
	findVideoById,
	listReadyVideos,
} from "./videos";
