# @bbdmux/web

Next.js app for bbDMux, built as a static export and hosted on Cloudflare Pages
(see ADR-7 in [docs/architecture.md](../../docs/architecture.md)).

Run it from the repository root with `bun dev`, or on its own with
`bun --filter @bbdmux/web dev`. Copy `.env.example` to `.env.local` first.

UI components come from `@bbdmux/ui`. Add shadcn components from this folder
with `bunx shadcn@latest add <component>`; they are written into
`packages/ui/src/components`.
