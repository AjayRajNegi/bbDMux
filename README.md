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
packages/ui/        shadcn/ui components
infra/terraform/    Infrastructure as code (Module 6)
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
