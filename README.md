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
packages/db/        Prisma schema, SQL migrations and (later) repositories
packages/tsconfig/  Shared TypeScript presets
packages/ui/        shadcn/ui components, Tailwind styles and PostCSS config
infra/terraform/    Infrastructure as code: `dev`/`test` (Task 1.9), `prod` (Module 6)
docs/               Architecture, implementation plan and tasks
```

Workspaces are declared in the root `package.json`; Bun does not use a separate
workspace file. `packages/shared` is a just-in-time package: its `exports` point
at TypeScript source and consumers compile it, so there is no build step.
`packages/db` works the same way. Its Prisma client is generated into
`packages/db/src/generated` (git-ignored) by the `generate` task, which
Turborepo runs before `typecheck`, `build` and `test`.

## Prerequisites

- Node 24 (see `.nvmrc`)
- Bun 1.3.8
- Docker, for local Postgres
- Terraform 1.11+, AWS CLI v2 and a Cloudflare account, for the `dev` cloud
  environment (see [infra/terraform/README.md](infra/terraform/README.md))

## Commands

| Command | Purpose |
| --- | --- |
| `bun install` | Install all workspace dependencies |
| `bun dev` | Run workspace dev tasks through Turborepo |
| `bun build` | Build all workspaces |
| `bun typecheck` | Type-check every workspace, tests included |
| `bun run test` | Run every workspace's unit tests once (see [Testing](#testing)) |
| `bun run test:integration` | Run integration tests against a fresh Postgres (needs Docker, or `TEST_DATABASE_URL`) |
| `bun run test:aws` | Run tests against the real AWS `test` environment (needs `TEST_RAW_BUCKET` and an AWS profile; see [AWS tests](#aws-tests)) |
| `bun lint` | Run Biome checks |
| `bun lint:ci` | Run Biome in CI mode |
| `bun format` | Format and apply safe Biome fixes |
| `bun clean` | Remove workspace build output |
| `bun db:up` | Start Postgres 16 in Docker and wait until it is healthy |
| `bun db:down` | Stop Postgres; data is kept in the `postgres-data` volume |
| `bun db:reset` | Stop Postgres, delete its volume, and start it empty |
| `bun db:migrate` | Apply pending migrations to `DATABASE_URL` (`prisma migrate deploy`) |
| `bun db:migrate:new -- <name>` | Write a new migration from schema changes, without applying it |

## Testing

Unit tests use [Vitest](https://vitest.dev) and run on Node, the production
runtime. Run them with `bun run test` from the root (all workspaces, cached by
Turborepo) or from one workspace. Use `bun run test:watch` inside a workspace
while you work.

> Always type `bun run test`, never a bare `bun test`. `bun test` starts Bun's
> own test runner, which ignores the Vitest config and runs the files on Bun
> instead of Node.

File conventions:

- `*.test.ts` is a unit test. It needs no network, Docker or cloud, and runs in
  milliseconds.
- `*.int.test.ts` is an integration test (Task 2.3 onwards). It starts a
  Postgres container. `bun run test` never runs these.
- `*.aws.test.ts` calls the real AWS `test` environment (Task 4.2 onwards). Only
  `bun run test:aws` runs these.
- Tests sit next to the code they test: `src/keys.ts` → `src/keys.test.ts`.

### Integration tests

`bun run test:integration` runs only `*.int.test.ts`. Its global setup
([packages/db/src/testing/global-setup.ts](packages/db/src/testing/global-setup.ts))
starts a throwaway `postgres:16` container with Testcontainers, applies the real
migrations with `prisma migrate deploy`, and gives the tests its URL. Files run
one at a time against that one database; call `resetDb(db)` from
`@bbdmux/db/testing` in `beforeEach` to empty every table.

`packages/db` and `services/api` both have integration tests, and both use this
setup (the API's `vitest.int.config.ts` points at `@bbdmux/db/testing/global-setup`).
The root script runs the workspaces one at a time (`--concurrency=1`): with
`TEST_DATABASE_URL` they share one database, and one workspace's `resetDb`
would empty the other's tables mid-test.

**Docker must be running.** If it isn't, the run fails within seconds with
"Could not start Postgres with Testcontainers. Is Docker running?".

To use an existing Postgres instead of Docker (for example a local Homebrew
install), point `TEST_DATABASE_URL` at a database **used only for tests**: every
test empties all its tables.

```sh
createuser --superuser bbdmux                    # once; skip if the role exists
createdb --owner bbdmux bbdmux_test              # once
TEST_DATABASE_URL=postgresql://bbdmux@localhost:5432/bbdmux_test bun run test:integration
```

### AWS tests

`bun run test:aws` runs only `*.aws.test.ts`, against the **`test`** environment's
resources, never `dev`: a dev worker would try to process the test objects.
Apply `infra/terraform/environments/test` first, then:

```sh
AWS_PROFILE=<profile with the test environment's local policy> \
AWS_REGION=us-east-1 \
TEST_RAW_BUCKET=bbdmux-test-raw \
bun run test:aws
```

The suite has two files. `storage/raw-uploads.aws.test.ts` tests the S3 adapter on its
own. `routes/upload.aws.test.ts` is the end-to-end upload: it creates a video through the
API, `PUT`s the parts to the presigned URLs, completes, and checks the S3 object and the
row. It also checks the bucket's CORS preflight for the app origin. The end-to-end file
needs the integration tests' Postgres too: Docker, or `TEST_DATABASE_URL` (see
[Integration tests](#integration-tests)).

Without `TEST_RAW_BUCKET` or `AWS_REGION` the run fails straight away with a message
saying what's missing, rather than skipping. Each test uses a new
`raw/<uuid>/source` key; leftover objects and uploads are removed by the bucket's
lifecycle rules, and the S3 events they fire sit unread in the `test` queue until
they expire. CI doesn't run these yet: it gets an AWS role in Module 9 (see the
TODO in `.github/workflows/ci.yml`).

The manual check against `dev`, a real clip through the API to the transcode queue, is
[`scripts/dev-upload.sh`](scripts/dev-upload.sh). See step 8 of
[`infra/terraform/README.md`](infra/terraform/README.md).

### Unit test rules

Unit tests must not read `process.env` or import a service's `config.ts`,
which validates the environment on import and throws when it is incomplete.
Pass dependencies in instead, as `createApp(deps)` does. Test files are
type-checked by `bun typecheck` but never bundled by `bun build`.

## Environment

Local development uses Postgres in Docker and real cloud resources for
everything else: the `dev` S3 raw bucket, SQS queue and R2 delivery bucket
(Task 1.9, `infra/terraform/environments/dev`). There is no AWS emulator.

`bun db:up` starts Postgres on `localhost:5432` with database, user and
password all `bbdmux`, matching `DATABASE_URL` in the example files. Another
Postgres already listening on port 5432 (for example a Homebrew service)
answers instead of the container, so stop it first
(`brew services stop postgresql@<version>`).

Alternatively, skip Docker and use that local Postgres directly: create a
`bbdmux` role and database once (`createuser --superuser bbdmux`,
`createdb --owner bbdmux bbdmux`) and point `DATABASE_URL` at it. Production
runs Postgres 16, so prefer 16 locally; a newer major works for now but could
hide version differences.

### Database schema

The schema lives in [packages/db/prisma/schema.prisma](packages/db/prisma/schema.prisma)
and the SQL migrations in `packages/db/prisma/migrations`. The Prisma CLI reads
`DATABASE_URL` from the shell, or else from `packages/db/.env`, which
`prisma.config.ts` loads with Node's built-in `process.loadEnvFile` (Prisma 7
does not read `.env` files itself):

```sh
cp packages/db/.env.example packages/db/.env
bun db:up && bun db:migrate          # bring the local database up to date
bun db:reset && bun db:migrate       # start again from an empty schema
```

To change the schema, edit `schema.prisma`, run
`bun db:migrate:new -- <name>`, read the generated `migration.sql`, then run
`bun db:migrate`. `db:migrate:new` needs a running database: Prisma replays
the existing migrations in a temporary shadow database to work out the
difference.

To create the cloud resources and fill in the values marked `replace-me`, follow
[infra/terraform/README.md](infra/terraform/README.md).

Copy the example file for the service you are running:

```sh
cp services/api/.env.example services/api/.env
cp services/worker/.env.example services/worker/.env
cp apps/web/.env.example apps/web/.env.local
cp packages/db/.env.example packages/db/.env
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

## Continuous integration

[.github/workflows/ci.yml](.github/workflows/ci.yml) runs on every pull request
and every push to `main`: `bun install --frozen-lockfile`, `biome ci`,
`turbo typecheck`, `turbo build`, `turbo test` (unit tests) and
`turbo test:integration` (Postgres via Testcontainers, using the runner's
Docker). A newer push to the same branch or pull request cancels the older run.
Tests that need the AWS `test` environment join later.
