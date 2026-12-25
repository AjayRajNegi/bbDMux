# bbDMux — Technical Design Document

*Phase 1: happy-path upload → transcode → HLS streaming · Draft v0.3 · 18 Dec 2026*

## 1. Overview

bbDMux is a YouTube-style video platform built as a learning project for backend, DevOps and system design. Phase 1 builds the core pipeline end to end on real AWS and Cloudflare infrastructure at toy scale (uploads capped at 20 MiB), while keeping an architecture that holds up on paper at the target scale.

**Goal:** a signed-in user uploads a video, and any visitor can stream it with adaptive bitrate (HLS).

**Non-goals for Phase 1:** thumbnails, observability stack, resumable uploads, retry and failure handling beyond basic wiring, private or unlisted videos, DASH, chunked parallel transcoding, comments, search, recommendations. These are tracked in the roadmap (§13).

## 2. Requirements and decisions

**Functional**

- FR1: an authenticated user can upload a video.
- FR2: anyone can stream a processed video (public videos only).
- FR3: anyone can browse a simple feed of ready videos.
- FR4: users sign up and sign in.

**Non-functional**

| Requirement | How Phase 1 addresses it |
| --- | --- |
| Availability over consistency | Playback depends only on CDN and object storage, never on the database. Feed and metadata reads may be briefly stale. |
| Adaptive bitrate | HLS master playlist with a multi-rung ladder; the player switches rungs by measured bandwidth. |
| Low latency streaming | Static segments served from Cloudflare’s edge cache; short 6 s segments; immutable cache headers on segments. |
| Scalability | Stateless API, queue-decoupled workers, CDN-fronted delivery. Designed for scale, load-tested at toy scale only. |

**Decision summary**

| Area | Choice |
| --- | --- |
| Frontend | Next.js (static export) on Cloudflare Pages |
| Backend | Node.js + TypeScript (Express) on AWS ECS Fargate |
| Database | PostgreSQL on Amazon RDS |
| Data access and migrations | Prisma 7 (`pg` driver adapter), SQL migrations in `packages/db` |
| Auth | Amazon Cognito (JWT verified by the API) |
| Raw storage | S3 private bucket, presigned multipart upload |
| Queue | Amazon SQS (standard) + dead-letter queue |
| Transcoder | Fargate worker running ffmpeg, one video per job |
| Streaming format | HLS with fMP4 segments (CMAF-ready) |
| Delivery storage + CDN | Cloudflare R2 behind Cloudflare CDN |
| IaC and CI/CD | Terraform (aws + cloudflare providers), GitHub Actions with OIDC |
| Testing | Vitest; Testcontainers Postgres for integration tests |

## 3. Scale: paper design vs. what we build

Assumptions: 500 MB average upload, 30 min watched per DAU per day at about 2.5 Mbps average bitrate, peak at 3–5x average.

| Metric | Paper scale (target) | Phase 1 build scale |
| --- | --- | --- |
| Uploads | 1M/day ≈ 12/s average, 60/s peak | A handful, by hand |
| Max file size | 256 GB | 20 MiB |
| Raw ingest | ≈ 500 TB/day ≈ 46 Gbps average | Megabytes |
| Storage growth | ≈ 1 PB/day including renditions | Negligible |
| Streaming egress | ≈ 5 Tbps average, ≈ 15 Tbps peak | Negligible |

Takeaways that shape the design: video bytes must never pass through our API; playback must be served by a CDN; transcoding must scale horizontally behind a queue; and a single-worker-per-video model is only valid at small file sizes (see Roadmap, chunked transcoding).

## 4. Architecture

```
Browser (Next.js on Cloudflare Pages)
   │ 1 POST /v1/videos              ┌───────────────┐
   ├───────────────────────────────▶│ API (Fargate) │──▶ RDS Postgres
   │◀──── presigned part URLs ──────│ Node/Express  │
   │ 2 PUT parts (direct to S3)     └───────┬───────┘
   ▼                                        │ 3 CompleteMultipartUpload
S3 raw bucket (private) ◀───────────────────┘
   │ 4 ObjectCreated event
   ▼
SQS transcode-jobs ──(3 failed receives)──▶ DLQ
   │ 5 long poll
   ▼
Worker (Fargate + ffmpeg) ──▶ reads S3 raw, writes status to RDS
   │ 6 upload HLS output (S3-compatible API)
   ▼
R2 hls bucket ──▶ Cloudflare CDN (cdn.<domain>) ──▶ hls.js player
```

**Happy-path flow**

1. Client calls `POST /v1/videos` with title, size and content type. The API validates the JWT and limits, calls `CreateMultipartUpload`, inserts a `videos` row as `PENDING_UPLOAD`, and returns presigned `UploadPart` URLs.
2. Client uploads the parts straight to S3, in parallel. No video bytes touch our servers.
3. Client calls `POST /v1/videos/:id/complete`. The API lists the uploaded parts from S3, checks them against the declared size, and calls `CompleteMultipartUpload`.
4. S3 emits an `ObjectCreated` event to SQS. This event is the trigger for processing; the API never enqueues anything.
5. The worker receives the message, marks the video `PROCESSING`, downloads the source, probes it, transcodes the ladder and packages HLS.
6. The worker uploads segments and playlists to R2 (master playlist last), then marks the video `READY`.
7. The client polls `GET /v1/videos/:id`. When `READY`, it receives a `playbackUrl` on the CDN domain and plays it with hls.js.

## 5. Key design decisions

**ADR-1: S3 events trigger the pipeline, not the API.** Enqueueing from the API after updating the database is a dual write: if the process dies between the two, you get a video that is uploaded but never processed, or the reverse. S3 is the source of truth for “the object exists”, so its event is the trigger. Trade-off: the worker may receive the event before the API has returned from `/complete`, so the worker owns the `PENDING_UPLOAD → PROCESSING` transition and tolerates that ordering. If we ever need API-originated jobs, we add a transactional outbox (roadmap).

**ADR-2: SQS instead of RabbitMQ or Redis.** Managed, durable, at-least-once, with visibility timeouts and a DLQ built in, which is exactly the semantics long-running jobs need. It also integrates natively with S3 events and ECS autoscaling. Redis lacks durable ack and redelivery semantics; RabbitMQ would add a broker to operate for no benefit here.

**ADR-3: Raw originals in S3, HLS output in R2 behind Cloudflare.** Ingest and processing are AWS-native (presigned multipart, S3 events, SQS, IAM). Delivery is egress-dominated, and R2 charges no egress fees and sits behind Cloudflare’s CDN with a custom domain. Cloudflare’s self-serve terms also restrict proxying large amounts of video from non-Cloudflare origins, while R2-backed delivery is the intended path (check current terms). Splitting the buckets also means the raw originals are never publicly reachable. Alternative if we want an all-AWS setup: S3 plus CloudFront with origin access control; the playback URL is the only thing that changes for clients.

*Cost at paper scale (approximate list prices, us-east-1; verify current pricing).* Transcoding compute is the same in both options because the worker runs on AWS either way. The differences are:

| Cost line | All-AWS (S3 + CloudFront) | S3 + R2 + Cloudflare (chosen) |
| --- | --- | --- |
| Worker → delivery store, ≈ 15 PB/month of renditions | Free (same region) | AWS internet egress, ≈ $0.05/GB at the top tier ≈ **$0.75M/month** |
| Rendition storage, growing ≈ 15 PB/month | S3 Standard ≈ $0.021/GB-month | R2 ≈ $0.015/GB-month, about $0.006/GB-month cheaper |
| CDN origin fetches | Free (S3 → CloudFront) | No egress fee; Class B operations on cache misses only |
| Viewer delivery, ≈ 1.6 EB/month | ≈ $0.02/GB list ≈ $32M/month; negotiated at this volume | Not public at this volume; enterprise contract |

The storage saving grows by about $90K/month for each month of stored renditions, so it overtakes the fixed AWS → R2 transfer cost after about 8 months. From then on S3 + R2 is cheaper on processing and storage. Viewer delivery is still roughly ten times all the other lines combined, even after a year of stored renditions, and is negotiated with either CDN at this volume, so it decides the real bill. Platforms at this scale usually end up running their own CDN with ISP peering. Two levers make the split cheaper still: Cloudflare Interconnect or Direct Connect for the AWS → R2 path (about $0.02/GB), and moving cold renditions to infrequent-access tiers on either side.

**ADR-4: Fargate worker that scales to zero.** The worker is a long-polling service on ECS Fargate, scaled by queue depth with step scaling (0 ↔ 1 task). The scaling metric is the sum `ApproximateNumberOfMessagesVisible + ApproximateNumberOfMessagesNotVisible`, computed with CloudWatch metric math. Visible messages alone are not enough: once the worker receives a message it becomes invisible, the visible count drops to 0, and scale-in would stop the task in the middle of a transcode. The message would then reappear, hit the same scale-in, and reach the DLQ after 3 receives. Counting in-flight messages keeps the task alive until the job is deleted. EventBridge Pipes with `RunTask` would give literal one-task-per-video, but Pipes deletes the message when the task is started, not when it succeeds, which loses retry semantics. Trade-off: CloudWatch SQS metrics lag by a minute or more, so the first job after idle has a cold start of a few minutes. Acceptable for a learning project.

**ADR-5: Cognito for auth.** Authentication is not the learning focus of this project. Cognito issues JWTs (PKCE flow from the browser); the API verifies them against the pool’s JWKS and upserts a `users` row on first request. It can be swapped for a hand-rolled auth later without touching the rest of the pipeline.

**ADR-6: HLS with fMP4 segments.** fMP4 (CMAF) segments can later serve DASH from the same files, so adding DASH becomes a manifest-only change. ffmpeg’s fMP4 output with multiple variant streams has layout quirks; if it fights us, fall back to MPEG-TS segments for Phase 1 and revisit.

**ADR-7: Static Next.js frontend.** All data comes from the API and CDN at runtime from the browser, so the app is built with `output: 'export'` and hosted on Cloudflare Pages. The watch page uses a query parameter (`/watch?v=<id>`) instead of a dynamic server route.

## 6. API

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/v1/videos` | JWT | Create metadata row, start multipart upload, return presigned part URLs |
| POST | `/v1/videos/:id/complete` | JWT, owner | Finish multipart upload; returns 202 |
| GET | `/v1/videos/:id` | none | Metadata, status, and `playbackUrl` when `READY` |
| GET | `/v1/videos?cursor=&limit=` | none | Ready videos, newest first, keyset pagination |
| GET | `/v1/me` | JWT | The signed-in user (`id`, `email`, `displayName`, `createdAt`); creates the `users` row on first sight |
| GET | `/healthz` | none | Liveness for the load balancer |

**`POST /v1/videos`**

- Request: `{ title, sizeBytes, contentType }`.
- Validation: title 1–100 characters; `sizeBytes` between 1 byte and 20 MiB; `contentType` in an allowlist (`video/mp4`, `video/quicktime`, `video/webm`).
- The video ID is a UUIDv7 generated by the API; the source key is `raw/{videoId}/source`.
- Part size is fixed at 5 MiB (the S3 minimum for non-final parts), so a 20 MiB file has at most 4 parts. Each presigned URL signs the part’s content length and expires in 15 minutes.
- Response: `201 Created` with `{ videoId, partSize, parts: [{ partNumber, url }] }`. There is no `Location` header: the video's URL follows from `videoId`.
- The multipart upload is started before the row is inserted. If the insert fails, the API aborts the upload and returns 500.
- Limited to 20 per user per hour, on top of the general limits below, since each call starts an upload that lingers for a day if it is never completed.

**`POST /v1/videos/:id/complete`**

- No request body. Only the owner may call it; anyone else gets 403. The API calls `ListParts` and treats S3 as the source of truth, rather than trusting client-supplied ETags. This also avoids having to expose the `ETag` header through CORS.
- It verifies that every planned part is there at exactly its planned size, then calls `CompleteMultipartUpload` and clears `upload_id`.
- Idempotent: a NULL `upload_id`, or any status past `PENDING_UPLOAD`, means the upload is already complete, and the API returns 202 again without calling S3. The API can't check the object itself, because it has no read access to `raw/*` (§10).
- 409 `CONFLICT` when parts are missing or the wrong size (`details` names them; upload them and retry), or when S3 no longer knows the upload and the row is still pending (it expired or was aborted; create a new video).
- Response: `202 Accepted` with the video, as `GET /v1/videos/:id` returns it.

**Cross-cutting:** JSON schemas shared between API and web via a common package (zod), consistent error shape, and basic per-IP and per-user rate limiting (in-process for now): 300 requests per minute per IP on `/v1`, 60 per minute per signed-in user, 429 `RATE_LIMITED` with `Retry-After` over either. CORS grants only the app origin, for `GET` and `POST` with `Authorization` and `Content-Type`.

## 7. Data model (PostgreSQL)

Your three core entities map as follows: `users` is the user, `videos` is video\_metadata, and the video itself is the set of objects in S3 and R2 referenced by key.

```sql
CREATE TYPE video_status AS ENUM ('PENDING_UPLOAD','PROCESSING','READY','FAILED');

CREATE TABLE users (
  id            uuid PRIMARY KEY,
  cognito_sub   text UNIQUE NOT NULL,
  email         text NOT NULL,
  display_name  text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE videos (
  id              uuid PRIMARY KEY,            -- UUIDv7, generated by the API
  owner_id        uuid NOT NULL REFERENCES users(id),
  title           text NOT NULL,
  status          video_status NOT NULL DEFAULT 'PENDING_UPLOAD',
  content_type    text NOT NULL,
  size_bytes      bigint NOT NULL,
  upload_id       text,                        -- S3 multipart upload id; NULL once completed
  source_key      text NOT NULL,               -- raw/{id}/source
  hls_master_key  text,                        -- hls/{id}/master.m3u8
  duration_ms     integer,
  source_width    integer,
  source_height   integer,
  renditions      jsonb,                       -- [{name, width, height, videoKbps}]
  failure_reason  text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  ready_at        timestamptz
);

-- Not partial: Prisma filters status with a parameter, which Postgres cannot match
-- against a partial index's WHERE (Task 2.4).
CREATE INDEX videos_feed_idx ON videos (status, created_at DESC, id);
CREATE INDEX videos_owner_idx ON videos (owner_id, created_at DESC);
```

**State machine**

| Transition | Actor | Rule |
| --- | --- | --- |
| `PENDING_UPLOAD → PROCESSING` | Worker, on S3 event | Conditional update: only from `PENDING_UPLOAD` or `PROCESSING` |
| `PROCESSING → READY` | Worker | Only after the master playlist is uploaded |
| `PROCESSING → FAILED` | Worker | Unplayable file, or the last allowed attempt failed |

A `READY` video is never moved backwards. Because transitions are conditional updates, duplicate S3 events and redelivered messages are harmless.

## 8. Transcoding worker

**Loop:** long-poll SQS (20 s) → process → delete the message only on success. Visibility timeout is 10 minutes, which is far above the expected runtime for 20 MiB clips. `maxReceiveCount` is 3, after which SQS moves the message to the DLQ.

**Per-message steps**

1. Parse the S3 event (the `Records` array; object keys are URL-encoded, with spaces as `+`). Extract `videoId` from `raw/{videoId}/source`. Acknowledge and ignore any other key, and the one-off `s3:TestEvent` message S3 sends when the notification is configured, which has no `Records`.
2. Conditionally set `PROCESSING`. If the video is already `READY`, acknowledge and exit (idempotency).
3. Download the source to local ephemeral storage.
4. `ffprobe`: require a video stream, record dimensions, duration and whether audio exists; reject files over a maximum duration (for example 5 minutes).
5. Select ladder rungs (below), then run ffmpeg once to produce all renditions and HLS playlists.
6. Clear any previous `hls/{videoId}/` prefix in R2 (safe on retry), upload init files and segments, then variant playlists, then `master.m3u8` last.
7. Update the row: `READY`, `hls_master_key`, `duration_ms`, dimensions, `renditions`, `ready_at`.
8. Delete the SQS message.

**Bitrate ladder**

| Rung | Resolution | Video | Audio |
| --- | --- | --- | --- |
| 240p | 426×240 | 400 kbps | 64 kbps |
| 480p | 854×480 | 1,200 kbps | 96 kbps |
| 720p | 1280×720 | 2,800 kbps | 128 kbps |
| 1080p | 1920×1080 | 5,000 kbps | 128 kbps |

Rules: include a rung only if its height is at most the source height (never upscale); always include at least the lowest rung; scale with `-2:H` to preserve aspect ratio. Codecs are H.264 High and AAC-LC for maximum device compatibility.

**ffmpeg essentials** (the command is generated from the ladder config, not hand-written)

- Video: `libx264`, `-preset veryfast`, per-rung `-b:v` with `-maxrate` about 1.07x and `-bufsize` about 1.5x the bitrate.
- Keyframes: `-force_key_frames expr:gte(t,n_forced*2)` and `-sc_threshold 0`, so every rendition has a keyframe every 2 s at identical timestamps. This is what makes seamless rung switching possible.
- HLS: `-f hls -hls_time 6 -hls_playlist_type vod -hls_segment_type fmp4 -hls_flags independent_segments -master_pl_name master.m3u8`.
- Variants: `-var_stream_map` built dynamically with names, for example `v:0,a:0,name:240p v:1,a:1,name:480p`; omit the `a:` entries when the probe shows no audio track, otherwise ffmpeg fails.

**Sizing:** 1 vCPU, 2 GB RAM Fargate task, default ephemeral storage. This is more than enough for short clips of 20 MiB.

## 9. Storage layout and delivery

**Raw bucket (S3, private):** `raw/{videoId}/source`.

**Delivery bucket (R2):**

```
hls/{videoId}/master.m3u8
hls/{videoId}/{rung}/index.m3u8
hls/{videoId}/{rung}/init.mp4
hls/{videoId}/{rung}/seg_00000.m4s
```

**Playback URL:** `https://cdn.<domain>/hls/{videoId}/master.m3u8`. No signing is needed because Phase 1 is public-only.

**Upload metadata and cache headers (set by the worker on upload)**

| Object | Content-Type | Cache-Control |
| --- | --- | --- |
| `*.m3u8` | `application/vnd.apple.mpegurl` | `public, max-age=300` |
| `*.m4s`, `init.mp4` | `video/mp4` | `public, max-age=31536000, immutable` |

**Cloudflare configuration**

- Custom domain `cdn.<domain>` attached to the R2 bucket so requests go through the CDN cache.
- A Cache Rule on that hostname so playlists and segments are cached at the edge and origin `Cache-Control` is respected.
- CORS on the bucket allowing `GET` and `HEAD` from the app origin, which hls.js requires.

**Player:** `hls.js` with native HLS fallback on Safari, automatic level selection, and `capLevelToPlayerSize` enabled so small players don’t fetch 1080p.

**Why playlists are written last:** a video isn’t reachable until its master playlist exists, so a half-uploaded or retried job can’t be streamed or cached in a broken state.

## 10. Security (Phase 1 baseline)

- Presigned URLs expire in 15 minutes and sign the content length, and the API rejects anything over 20 MiB at creation time. `/complete` double-checks sizes via `ListParts`.
- Raw bucket is fully private with public access blocked; only the worker role can read it.
- Least-privilege IAM per task role. API: create, list and abort multipart and `PutObject` on `raw/*`. Worker: `GetObject` on `raw/*`, SQS receive, delete and change-visibility, and read the secrets it needs.
- Secrets (database credentials, R2 API token) live in AWS Secrets Manager. R2 uses its own S3-compatible API tokens, not IAM.
- Bucket lifecycle: abort incomplete multipart uploads after 1 day; expire raw objects after 30 days.
- Browser CORS on the raw bucket allows only `PUT` from the app origin.

## 11. Infrastructure and DevOps

**AWS resources**

| Resource | Notes |
| --- | --- |
| VPC, 2 AZs | Public subnets for Fargate tasks (public IPs, tight security groups, no NAT gateway to save cost); isolated private subnets for RDS; free S3 gateway endpoint |
| ECR | Repositories for `api` and `worker` images |
| ECS cluster (Fargate) | `api` service (0.25 vCPU, 0.5 GB, 1 task) behind an ALB; `worker` service (1 vCPU, 2 GB) with step scaling (0 ↔ 1) on visible + in-flight SQS messages (ADR-4) |
| ALB | HTTPS with an ACM certificate for `api.<domain>`, health check on `/healthz` |
| RDS PostgreSQL 16 | `db.t4g.micro`, single AZ, private subnets, credentials in Secrets Manager |
| S3 raw bucket | CORS, lifecycle rules, `ObjectCreated` notification to SQS with prefix `raw/` |
| SQS | `transcode-jobs` (visibility 600 s, long polling) and `transcode-jobs-dlq` (14-day retention, `maxReceiveCount` 3) |
| Cognito | User pool plus a public app client (PKCE, no client secret) |
| Secrets Manager | Database credentials, R2 token |
| AWS Budgets | A cost alarm. This is a guardrail, not observability |

**Cloudflare resources:** R2 bucket and token, DNS records (`api` pointing at the ALB, `cdn` bound to R2), Pages project for the web app, Cache Rules.

**Terraform:** one repo, modules for `network`, `data`, `storage`, `queue`, `compute`, `auth` and `edge`; remote state in S3 with locking; variables for region, domain and environment. Both the `aws` and `cloudflare` providers are used, so ACM validation records are created in Cloudflare DNS from the same plan.

Environments:

- `prod`: the full stack.
- `dev` and `test`: only `storage`, `queue` and `auth`, plus an R2 bucket for delivery. These hold a raw bucket with its CORS, lifecycle and `raw/` event notification, the transcode queue and DLQ, a Cognito user pool, and IAM. They are created early (Modules 1 and 3) because local development runs against them, and they cost close to nothing when idle.

Resource names carry the environment, for example `bbdmux-dev-raw` and `bbdmux-dev-transcode-jobs`.

**Repository layout**

```
bbdmux/
  apps/web/            Next.js (static export)
  services/api/        Express API
  services/worker/     SQS consumer + ffmpeg
  packages/shared/     zod schemas, ladder config, key helpers
  packages/db/         Prisma schema, migrations, client, repositories
  infra/terraform/     modules + environments
  docker-compose.yml   Postgres only
  .github/workflows/
```

**Local development:** no AWS emulator. Postgres runs in `docker-compose`. The API, the worker (with ffmpeg installed on the host) and the web app run on the host. They talk to the real `dev` environment: an S3 raw bucket, SQS, and an R2 delivery bucket read through its `r2.dev` development URL.

- **Why real AWS:** the pipeline's key behaviours are cloud behaviours: browser uploads to presigned multipart URLs, CORS, and S3 `ObjectCreated` events reaching SQS. Emulators either need an account (LocalStack) or cannot produce S3 → SQS events (MinIO with ElasticMQ). Exercising the real thing from day one also removes a class of "works locally" surprises.
- **Credentials:** a named AWS profile (`AWS_PROFILE`, ideally IAM Identity Center/SSO), never long-lived keys in `.env`. R2 uses a scoped R2 API token. The S3 SDK needs no endpoint override.
- **Trade-offs:** you need internet access and an AWS account to run the pipeline. Each developer needs their own `dev` stack, because two workers on one queue would steal each other's jobs. Leftover objects are cleaned up by the same lifecycle rules as production.

**CI/CD (GitHub Actions, AWS access via OIDC with no long-lived keys)**

- Pull request: lint, type-check, unit tests, integration tests (§12) against the `test` environment through a read/write role scoped to it, `terraform fmt`, `validate` and `plan`.
- Main branch: build and push images to ECR, `terraform apply` behind a manual approval, run database migrations as a one-off ECS task, force a new ECS deployment, deploy the web app to Cloudflare Pages.

**Cost guardrails:** left running 24×7, expect roughly $40–70/month, dominated by the ALB, RDS and the API task (rough estimate; verify in the AWS pricing calculator and your free-tier or credit status). Include public IPv4 addresses: AWS charges about $3.60/month for each one, which covers the ALB's addresses and every Fargate task's public IP, the price of skipping a NAT gateway. The worker scales to zero. The `dev` and `test` environments (buckets, queues, R2) cost cents per month when idle. Use `terraform destroy` for the AWS stack during idle weeks, and set the Budgets alarm at an amount you’re comfortable with.

## 12. Testing strategy and build order

Write the failing test first at each milestone.

**Test layers**

- **Unit (pure functions):** part planner (size to parts), ladder selection, S3 event parser (including URL-decoded keys, unknown prefixes and `s3:TestEvent`), state-transition rules, key builders, ffmpeg argument builder.
- **Integration:** Testcontainers Postgres plus the real `test` environment's S3, SQS and R2 bucket (never `dev`, so a running dev worker cannot consume test messages). Every run writes under a unique video ID and the suite runs serially against the queue. API: create then upload parts then complete, asserting row state and S3 object. Worker: run real ffmpeg on a 2-second fixture clip, then assert with `ffprobe` and a playlist parser that the rungs, segment durations, keyframe alignment and master playlist are correct, and that the row ends `READY`.
- **Idempotency tests (happy-path edition):** deliver the same S3 event twice; the second run must be a no-op.
- **Smoke test against real AWS:** a script that uploads a small fixture through the deployed API, polls until `READY`, fetches the master playlist and a segment from the CDN, and asserts status codes, content types and a cache hit on the second request.
- **Manual check:** play it in the web app and throttle the network in browser dev tools to watch the player switch rungs.

**Milestones**

| # | Milestone | Failing tests first | Done when |
| --- | --- | --- | --- |
| M0 | Monorepo, Postgres in docker-compose, `dev` cloud resources, CI skeleton | Health check test | Local Postgres boots; an object put at `raw/<uuid>/source` in the dev bucket reaches the dev queue; CI green |
| M1 | API upload flow against the `dev` environment | Create and complete tests; validation and auth tests | Parts uploaded via presigned URLs produce an S3 object and row |
| M2 | Worker transcode | ffprobe and playlist assertions on fixture | Fixture becomes HLS ladder on disk |
| M3 | Local end-to-end | Event to SQS to worker to `READY` | Full pipeline passes locally |
| M4 | Terraform `prod` baseline | `plan` clean | VPC, S3, SQS, RDS, ECR, Cognito exist in `prod` |
| M5 | Deploy API and worker | Smoke test up to `PROCESSING` | Real upload triggers the worker; scale 0 → 1 works |
| M6 | R2 and Cloudflare delivery | CDN smoke test | Playlist and segments load via `cdn.<domain>` with cache hits |
| M7 | Next.js UI | Component tests for upload and watch pages | Upload, feed and playback in a browser |
| M8 | CI/CD | Pipeline runs on main | Merge deploys everything with one approval |
| M9 | Teardown and cost hygiene | Destroy and rebuild from scratch | Environment is reproducible |

## 13. Roadmap (not in Phase 1)

**Phase 2: reliability and failure handling**

- Resumable uploads: S3 multipart already supports this. The client persists `uploadId` and completed parts, calls `ListParts` after a disconnect, and uploads only what’s missing; the API needs an endpoint to re-issue presigned URLs for missing parts.
- Proper retry story: heartbeat that extends the visibility timeout, DLQ consumer that marks `FAILED` with a reason, poison-file handling, and retry tests with fault injection.
- Transactional outbox, if any job becomes API-originated.
- Upload session expiry and cleanup of stale `PENDING_UPLOAD` rows and orphaned multipart uploads.
- Per-user upload quotas and stronger rate limiting; virus and content scanning before publish.

**Phase 3: scalable transcoding**

- Chunked parallel transcoding as a task graph: split at GOP boundaries, fan out chunks, encode in parallel, stitch and package. Orchestrate with Step Functions or SQS fan-out and track per-chunk state.
- Raise the size cap toward 256 GB; spot capacity for workers; queue-age-based autoscaling.
- Compare against managed transcoding (AWS Elemental MediaConvert) on cost and control.

**Phase 4: delivery and playback features**

- Thumbnails and preview sprites; subtitles and multiple audio tracks.
- DASH from the existing CMAF segments; additional codecs (HEVC, AV1) and per-title encoding ladders.
- Private and unlisted videos with signed URLs or tokens validated at the edge (Cloudflare Worker).
- Tiered caching and cache-hit tuning; analytics on startup time and rebuffering.

**Phase 5: data and product layer**

- View counts and watch events through a stream (Kinesis or Kafka) with eventually consistent aggregates.
- Redis cache for hot metadata, read replicas, and a partitioning or sharding plan for `videos`.
- Search, comments, subscriptions, recommendations.

**Phase 6: operations**

- Observability: structured logs, metrics, distributed tracing, queue depth and age alarms, transcode SLOs.
- Multiple environments, blue/green or canary deploys, load tests (k6), chaos experiments.
- Storage lifecycle and tiering (raw to cold storage), cost dashboards, multi-region delivery.

## 14. Changes from your original design

- **Enqueue moved off the API.** The S3 `ObjectCreated` event enqueues the job, so a video can only be picked up once it is fully uploaded, and there is no dual write.
- **Bytes never touch the API.** The API only issues presigned URLs and completes the multipart upload.
- **Queue is SQS.** It replaces the RabbitMQ or Redis options because of managed durability, visibility timeout and DLQ.
- **Playback is CDN-served, not presigned.** Public videos are served from Cloudflare’s edge; per-segment presigned URLs would not scale and aren’t needed.
- **Raw and delivery storage are separate.** Originals are private; only processed output is public.
- **Status semantics are strict.** `READY` is set only after the master playlist is uploaded, not when the upload finishes.

## 15. Assumptions and open items

- You own (or will buy) a domain managed in Cloudflare. Without one you can use the R2 development URL, but it is rate-limited and not CDN-cached, which defeats the delivery part of the exercise.
- Single AWS region, set via a Terraform variable.
- TypeScript across the monorepo with Bun as the package manager and Node 24 as the runtime; tests run on Vitest.
- Local development and integration tests need an AWS account and a Cloudflare account; see §11.
- Cognito is acceptable for auth; swapping it later is isolated to the API’s auth middleware and the web sign-in flow.
- Maximum duration for a single upload is enforced at 5 minutes in the worker; adjust if you want longer clips within the 20 MiB cap.

## 16. Revision history

**v0.6 (25 Dec 2026)**

- **`POST /v1/videos` (§4, §6).** Returns `201 Created`. §4 step 1 now lists the S3 call before the insert, matching v0.4. An insert failure aborts the started upload. A per-user limit of 20 uploads an hour applies to this route only (Task 4.3).
- **`POST /v1/videos/:id/complete` (§6, §7).** A NULL `upload_id` records a completed upload, instead of checking the object with `HeadObject`. 403 for anyone but the owner, and 409 `CONFLICT` for missing or wrong-sized parts and for an expired upload (Task 4.5).
- **Module 4 in short.** The upload API is in place: create (201), complete (202, idempotent), read (`GET /v1/videos/:id`, public, with `playbackUrl` when `READY`, never the failure reason), and the feed (`GET /v1/videos`, opaque keyset cursor). §7 changes only the meaning of a NULL `upload_id`; there is no migration. M1 is checked by `test:aws` against the `test` bucket and by a manual upload to `dev` (Tasks 4.1–4.7).

**v0.5 (23 Dec 2026)**

- **Cognito in `dev` and `test` (§11).** Both environments get their own user pool from a reusable `auth` module, which `prod` will reuse. Local development verifies real Cognito tokens instead of bypassing auth. Their app clients also allow `USER_PASSWORD_AUTH`, so tokens for test users come from the CLI until the web sign-in page exists (Task 3.3).
- **`GET /v1/me` (§6).** A new authenticated endpoint that returns the signed-in user. It is the end-to-end check of token verification and the `users` upsert (ADR-5), and the web app's "who am I" call (Task 3.5).
- **Rate limits and CORS (§6).** The limits now have numbers, and CORS is spelled out (Task 3.6).

**v0.4 (21 Dec 2026)**

- **Feed index (§7).** `videos_feed_idx` is now `(status, created_at DESC, id)` instead of a partial index on `READY` rows. Prisma sends the status filter as a parameter, and Postgres can't match that against a partial index's predicate, so the feed sorted the whole table (Task 2.4).
- **Upload order (§4).** The API creates the S3 multipart upload before inserting the `videos` row, so a failed S3 call leaves no orphaned row. An orphaned multipart upload is aborted by the bucket's 1-day lifecycle rule instead (Task 2.4, applies from Module 4).

**v0.3 (18 Dec 2026)**

- **Data access (§2, §11).** Prisma 7 with the `pg` driver adapter, in a new `packages/db` workspace that owns the schema, migrations and repositories. The database schema itself is unchanged from §7.
- **Test runner (§2, §15).** Vitest, which was open, with Testcontainers Postgres for integration tests as §12 already planned.

**v0.2 (16 Dec 2026)**

- **Worker scale-in fix (ADR-4).** Scaling uses visible + in-flight SQS messages, so a running transcode is never scaled in.
- **Delivery storage stays split (ADR-3).** Added the paper-scale cost comparison: S3 + R2 pays an AWS egress cost to move renditions into R2, and the cheaper R2 storage overtakes it after about 8 months. Viewer delivery dominates either way.
- **No LocalStack (§11).** Local development and integration tests run against real `dev` and `test` cloud environments; only Postgres runs in Docker.
- **S3 test events (§8, §12).** The worker acknowledges and ignores `s3:TestEvent`.
- **Cost (§11).** Public IPv4 charges added to the estimate.
