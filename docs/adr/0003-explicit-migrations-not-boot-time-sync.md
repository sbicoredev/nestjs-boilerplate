# 3. Explicit migrations, never `synchronize` or auto-run at boot

Date: 2026-01-01

## Status

Accepted

## Context

TypeORM can generate and apply schema changes from entities when it connects (`synchronize: true`), and can apply pending migrations at boot (`migrationsRun: true`). Both are convenient for solo, local work. Both are dangerous once more than one instance can start at the same time, or once schema changes need review.

- **`migrationsRun: true`** saves a deploy step. But with N replicas starting together in a rolling deploy, N copies of the migration runner race against one database with no coordination.
- **`synchronize: true` in production** needs no migration files. But there is no review before a change goes live, no reliable rollback, and it can silently produce destructive changes, such as dropped columns, that a hand-reviewed migration would have caught.

## Decision

We will never let the running app change the schema.

- `synchronize` defaults to `false` (`DB_SYNC=false`) and is forced off in production. The standalone migration `DataSource` hardcodes `synchronize: false`.
- `DatabaseModule` sets `migrationsRun: false` and registers no migrations at all.
- Migrations run explicitly, as their own deploy step. From sources that is `pnpm run migration:run` (through `tsx`). From the production image, which has no `tsx` or pnpm, it is `node node_modules/typeorm/cli.js -d dist/core/database/data-source.js migration:run` (`pnpm run migration:run:prod`).
- Migrations live in `src/database/migrations/`. The compiled `dist/database/migrations/` then mirrors `src/database/`, and `data-source.ts` finds entities and migrations relative to itself from either tree.
- CI applies all migrations to an empty database, runs `migration:check` (non-zero when entities and migrations have drifted), and reverts and re-applies the latest migration.

## Consequences

Schema changes can be reviewed as a diff, rolled back with `pnpm run migration:revert`, and are safe when replicas start concurrently.

The deploy pipeline needs one more explicit step. Migrations must run, and succeed, before the new version takes traffic, and that has to be encoded in your deploy tooling.

We should revisit this if deploy tooling offers a reliable "run exactly once before any replica starts" primitive, such as a migration Job or init step in your orchestrator. Then `migrationsRun: true` could be reconsidered, but the explicit step stays the default until that primitive actually exists.
