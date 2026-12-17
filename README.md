# bbDMux

A YouTube-style video platform built as a learning project. Phase 1 covers the
happy path: upload a video, transcode it into an HLS ladder, and stream it from
the CDN. See [docs/architecture.md](docs/architecture.md) for the full design.

## Repository layout

```
apps/web/           Next.js app (static export target)
services/api/       Express API
services/worker/    SQS consumer + ffmpeg
packages/shared/    Domain constants, types and pure helpers
packages/tsconfig/  Shared TypeScript presets
packages/ui/        shadcn/ui components, Tailwind styles and PostCSS config
infra/terraform/    Infrastructure as code: `dev`/`test` (Task 1.9), `prod` (Module 6)
docs/               Architecture, implementation plan and tasks
```

Workspaces are declared in the root `package.json`; Bun does not use a separate
workspace file. `packages/shared` is a just-in-time package: its `exports` point
at TypeScript source and consumers compile it, so there is no build step.

## Prerequisites

- Node 24 (see `.nvmrc`)
- Bun 1.3.8

## Commands

| Command | Purpose |
| --- | --- |
| `bun install` | Install all workspace dependencies |
| `bun dev` | Run workspace dev tasks through Turborepo |
| `bun build` | Build all workspaces |
| `bun typecheck` | Type-check every workspace |
| `bun lint` | Run Biome checks |
| `bun lint:ci` | Run Biome in CI mode |
| `bun format` | Format and apply safe Biome fixes |
| `bun clean` | Remove workspace build output |

## Environment

Local development uses Postgres in Docker and real cloud resources for
everything else: the `dev` S3 raw bucket, SQS queue and R2 delivery bucket
(Task 1.9, `infra/terraform/environments/dev`). There is no AWS emulator.

Copy the example file for the service you are running:

```sh
cp services/api/.env.example services/api/.env
cp services/worker/.env.example services/worker/.env
cp apps/web/.env.example apps/web/.env.local
```

Services load `.env` with Node's built-in `--env-file` flag; there is no
`dotenv` dependency. On ECS, variables are injected directly. Next.js loads
`apps/web/.env.local` automatically.

AWS credentials come from the named profile in `AWS_PROFILE` (use
`aws sso login`); on ECS the task role is used and `AWS_PROFILE` is unset.
The worker's `DELIVERY_*` variables describe the separate R2 delivery store,
which uses an R2 API token rather than IAM. The worker also needs `ffmpeg` and
`ffprobe` on the host `PATH`.

`NEXT_PUBLIC_*` values are baked into the static bundle at build time, so set
them when running `bun build`.
