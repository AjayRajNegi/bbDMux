-- Replace the partial feed index with a full one led by `status`. Prisma sends the status
-- filter as CAST($1::text AS video_status), which Postgres cannot prove matches a partial
-- index's `WHERE status = 'READY'`, so the old index was never used by the feed query.
-- Hand-edited: Prisma generated only the CREATE, because without the `partialIndexes`
-- preview feature it no longer sees the old partial index.

-- DropIndex
DROP INDEX "videos_feed_idx";

-- CreateIndex
CREATE INDEX "videos_feed_idx" ON "videos"("status", "created_at" DESC, "id");
