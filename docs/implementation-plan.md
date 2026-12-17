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
| 1 | Foundation and local environment | Monorepo, TypeScript, Biome, shared package, config, service skeletons, local Postgres, `dev` cloud resources (S3, SQS, R2), baseline CI | Detailed below |
| 2 | Data layer | Schema and migrations, DB client, repositories, status transitions | Pending |
| 3 | API core and auth | App structure, error model, validation, Cognito JWT middleware, user upsert, rate limiting, CORS | Pending |
| 4 | Upload and video API | Presigned multipart creation, completion, video read and feed endpoints | Pending |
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
