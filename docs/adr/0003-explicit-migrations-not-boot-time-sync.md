# ADR 0003: Explicit migrations, never `synchronize` or auto-run at boot

- **Status**: Accepted
- **Date**: 2026-01-01 (retroactively documented from existing code); updated 2026-12-12 for the migration move and the drift check

## Context

TypeORM offers `synchronize: true` (auto-generate and apply schema changes
from entities at connection time) and `migrationsRun: true` (apply
pending migrations automatically at boot). Both are convenient for
solo/local development but dangerous once more than one instance of the
app can start concurrently, or once schema changes need review.

## Decision

- `synchronize` defaults to `false` (`DB_SYNC=false`) and is forced off in `production`
  (`environment !== "production" && dbCfg.sync`); the standalone migration `DataSource`
  never enables it (`synchronize: false`, hardcoded).
- `migrationsRun: false` in `DatabaseModule`, and the app registers **no** migrations at
  all — the running app never applies migrations itself. They are run explicitly, as a
  distinct deploy step: `pnpm run migration:run` from sources (tsx), or
  `node node_modules/typeorm/cli.js -d dist/core/database/data-source.js migration:run`
  (`pnpm run migration:run:prod`) from the production image, which has no tsx or pnpm.
- Migrations live in `src/database/migrations/` (moved from a top-level `database/`
  directory), so the compiled `dist/database/migrations/` mirrors `src/database/` and
  `data-source.ts` finds entities and migrations relative to itself, from either tree.
- CI applies all migrations to an empty database, runs `migration:check` (exits non-zero
  when entities and migrations have drifted) and reverts and re-applies the latest one.

## Alternatives considered

- **`migrationsRun: true`** — one less deploy step. Rejected: with N
  replicas starting concurrently during a rolling deploy, N copies of the
  migration runner would race against the same database, with no
  coordination between them.
- **`synchronize: true` in production** — no migration files to write at
  all. Rejected: no review step before a schema change goes live, no
  reliable rollback, and can silently produce destructive changes
  (dropped columns) that a hand-reviewed migration would have caught.

## Consequences

- **Easier**: schema changes are reviewable (a migration file is a diff
  someone can look at before it runs), rollback-able
  (`pnpm run migration:revert`), and safe under concurrent replica
  startup.
- **Harder**: one more explicit step in the deploy pipeline — migrations
  must run (and succeed) before the new app version starts serving
  traffic, which needs to be encoded in deploy tooling rather than being
  automatic.

## Revisit when

If deploy tooling adds a reliable "run this exactly once, before any
replica starts" primitive (e.g. a dedicated migration Job/init step in
your orchestrator) — at that point, `migrationsRun: true` becomes safe to
reconsider, but the explicit-step approach should remain the default
until that primitive is actually in place, not assumed.
