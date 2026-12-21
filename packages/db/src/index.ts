// Public entry point of @bbdmux/db. The client factory arrives in Task 2.3 and repositories in
// Tasks 2.4 and 2.5. Services import from here, never from `./generated`, so Prisma stays an
// implementation detail of this package.
