# Implementation Guide

## 1. How to use this guide

This guide turns the Phase 1 TDD into an ordered set of modules, each split into tasks. The other modules are listed in the module map and will be expanded one at a time.

Every task uses the same five sections:

- **Goal:** the outcome of the task in one or two sentences.
- **Requirements Covered:** the TDD sections, decisions or requirements the task implements.
- **Acceptance Criteria:** observable conditions that make the task done.
- **Out of Scope:** things that look related but belong to another task or module.
- **Important implementation notes:** decisions, gotchas and rationale you will want before you start.

## 2. Module map

| # | Module | Scope | Status |
| --- | --- | --- | --- |
| 1 | Foundation and local environment | Monorepo, TypeScript, Biome, shared package, config, service skeletons, local Postgres, `dev` cloud resources (S3, SQS, R2), baseline CI | Done (tasks `docs/tasks/01-foundation/`) |
| 2 | Data layer | Test runner, schema and migrations (Prisma), DB client, repositories, status transitions | Done (tasks `docs/tasks/02-data-layer/`) |
| 3 | API core and auth | App structure, error model, validation, Cognito JWT middleware, user upsert, rate limiting, CORS | Done (tasks `docs/tasks/03-api-core-auth/`) |
| 4 | Upload and video API | Presigned multipart creation, completion, video read and feed endpoints | Detailed below (tasks `docs/tasks/04-upload-video-api/`) |
| 5 | Transcoding worker | SQS consumer, S3 event parsing, probe, ffmpeg builder, HLS packaging, publishing, status updates | Pending |
| 6 | AWS infrastructure | Terraform `prod` environment: network, RDS, S3, SQS, ECR, ECS, ALB, Cognito, secrets, budgets. Reuses the `storage` and `queue` modules from Task 1.9 | Pending |
| 7 | Delivery edge | R2 bucket, Cloudflare DNS, custom domain, cache rules, CORS | Pending |
| 8 | Web app | Auth flow, upload UI, feed, watch page with hls.js | Pending |
| 9 | CI/CD and deployment | Dockerfiles, ECR push, GitHub OIDC, deploy pipeline, migration task, Pages deploy | Pending |
| 10 | Teardown and cost hygiene | Destroy and rebuild runbook, budget alarms | Pending |

Modules 2 to 5 run on your machine against local Postgres and the `dev` cloud resources from Task 1.9. The rest of the cloud work starts at Module 6.

### Module 1 completion checklist

Module 1 is complete when, from a clean clone, all of the following work:

1. `bun install` finishes without errors.
2. `bun lint`, `bun turbo typecheck` and `bun turbo build` all pass.
3. `bun db:up` brings up Postgres, the `dev` environment is applied, and the manual S3-to-SQS check from Task 1.9 succeeds.
4. `bun dev` starts the API on port 3000, the worker idle loop, and the web app on port 3001.
5. `curl localhost:3000/healthz` returns 200, and the web placeholder pages render.
6. Stopping `bun dev` with Ctrl+C shuts the API and worker down cleanly.
7. The CI workflow is green on a pull request.

### Module 2 tasks

| Task | Title | Depends on |
| --- | --- | --- |
| [2.1](tasks/02-data-layer/T-2.1.md) | Test runner (Vitest) and testing conventions | Module 1 |
| [2.2](tasks/02-data-layer/T-2.2.md) | Database package, Prisma schema and initial migration | 2.1 |
| [2.3](tasks/02-data-layer/T-2.3.md) | Database client, service wiring and integration test harness | 2.2 |
| [2.4](tasks/02-data-layer/T-2.4.md) | Users and videos repositories | 2.3 |
| [2.5](tasks/02-data-layer/T-2.5.md) | Video status state machine | 2.4 |

Stack decisions for this module: Prisma 7 (stable, not the 8.x release candidates) with the `pg` driver adapter for data access and migrations, Vitest for tests, and Testcontainers for Postgres in integration tests.

### Module 2 completion checklist

Module 2 is complete when, from a clean clone with Docker running, all of the following work:

1. `bun run test` passes without Docker, network or cloud access.
2. `bun db:up && bun db:migrate` creates the schema from TDD §7, and a second `bun db:migrate` is a no-op.
3. `bun run test:integration` starts its own Postgres 16 container and passes.
4. `bun dev` starts the API and the worker connected to the local database, and both exit cleanly on Ctrl+C. With Postgres stopped, both exit at startup with a clear error.
5. The CI workflow runs typecheck, build, unit tests and database integration tests, and is green on a pull request.
6. The repositories cover every database call that Modules 3 to 5 need: upsert a user, create, read and list videos, and the three status transitions.

### Module 3 tasks

| Task | Title | Depends on |
| --- | --- | --- |
| [3.1](tasks/03-api-core-auth/T-3.1.md) | API app structure and error model | Module 2 |
| [3.2](tasks/03-api-core-auth/T-3.2.md) | Request validation | 3.1 |
| [3.3](tasks/03-api-core-auth/T-3.3.md) | Cognito user pool for dev and test | Module 1 |
| [3.4](tasks/03-api-core-auth/T-3.4.md) | JWT verification middleware | 3.1, 3.3 |
| [3.5](tasks/03-api-core-auth/T-3.5.md) | Current user: upsert on first request and `GET /v1/me` | 3.2, 3.4 |
| [3.6](tasks/03-api-core-auth/T-3.6.md) | Rate limiting and CORS for authenticated requests | 3.5 |

Decisions for this module: local development and the `test` environment use a real Cognito user pool, not an auth bypass. The API verifies Cognito ID tokens, because they carry the email the `users` row needs. Tests sign their own tokens with a locally generated key, so unit tests need no network. Dependencies to confirm before adding: `aws-jwt-verify` (Task 3.4) and `express-rate-limit` (Task 3.6).

### Module 3 completion checklist

Module 3 is complete when, from a clean clone, all of the following work:

1. `bun run test` passes without Docker, network or cloud access. It covers the error shape, validation, every token rejection case, rate limits and CORS.
2. `bun run test:integration` passes, including the API's user upsert tests against Testcontainers Postgres.
3. `terraform apply` in `dev` creates the user pool and app client, and the README recipe produces an ID token for a test user.
4. With that token, `curl -H "Authorization: Bearer $TOKEN" localhost:3000/v1/me` returns your user, and the row exists in local Postgres. Without a token it returns 401 in the shared error shape.
5. The API refuses to start with the Cognito variables missing, and fails at startup with a wrong pool ID.
6. Every error response has the shape `{ error: { code, message, requestId } }`, and no response or log line contains a token.
7. The CI workflow is green on a pull request.

### Module 4 tasks

| Task | Title | Depends on |
| --- | --- | --- |
| [4.1](tasks/04-upload-video-api/T-4.1.md) | Upload and video contracts, part planner and video IDs | Module 3 |
| [4.2](tasks/04-upload-video-api/T-4.2.md) | S3 raw uploads adapter | 4.1 |
| [4.3](tasks/04-upload-video-api/T-4.3.md) | `POST /v1/videos`: create a video and start its upload | 4.2 |
| [4.4](tasks/04-upload-video-api/T-4.4.md) | `GET /v1/videos/:id`: video status and playback URL | 4.1 |
| [4.5](tasks/04-upload-video-api/T-4.5.md) | `POST /v1/videos/:id/complete`: finish the upload | 4.3, 4.4 |
| [4.6](tasks/04-upload-video-api/T-4.6.md) | `GET /v1/videos`: the feed | 4.4 |
| [4.7](tasks/04-upload-video-api/T-4.7.md) | End-to-end upload against real S3 | 4.5 |

Decisions for this module:
- Routes depend on a small `RawUploads` interface. Unit and database tests use an in-memory fake; only `test:aws` touches real S3, and only the `test` environment.
- The API never reads `raw/*` (TDD §10). `/complete` records completion by clearing `upload_id`, instead of checking the object with `HeadObject`.
- `GET /v1/videos/:id` is public for every status but hides internal fields such as `failureReason`.
- Video IDs are UUIDv7, from a small generator in `@bbdmux/shared`.

Dependencies to confirm before adding: `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` (Task 4.2).

### Module 4 completion checklist

Module 4 is complete when, from a clean clone, all of the following work:

1. `bun run test` passes without Docker, network or cloud access. It covers the part planner, video IDs, request schemas, presigned URL parameters, the cursor and the response serializer.
2. `bun run test:integration` passes, covering create, complete (including its retry and conflict cases), read and feed against Testcontainers Postgres with the fake `RawUploads`.
3. With the `test` environment applied and `TEST_RAW_BUCKET` set, `bun run test:aws` passes: a real multipart upload completes, a wrong-length `PUT` is rejected, and the bucket's CORS allows the app origin.
4. Against `dev` with `bun dev`, `scripts/dev-upload.sh` (`infra/terraform/README.md` step 8) creates, uploads and completes a real clip, and an `ObjectCreated` message for `raw/<id>/source` arrives in `bbdmux-dev-transcode-jobs`.
5. `GET /v1/videos/:id` and `GET /v1/videos` need no token, and every endpoint's error responses use the shared shape.
6. No log line contains a token or a presigned URL.
7. The CI workflow is green on a pull request.
