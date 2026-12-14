# Data layer

PostgreSQL through TypeORM, connected with a single `DB_URL`. Postgres 18 is what Docker Compose and CI use. `DB_TYPE` also accepts MySQL and MariaDB, but the shipped migration and CI target Postgres.

For how to write migrations, see [Database and migrations](../guides/database-and-migrations.md). For the tables, see [Database schema](../reference/database-schema.md).

## Two TypeORM setups

There are two separate TypeORM configurations. Know which is which.

|                      | `src/core/database/database.module.ts`              | `src/core/database/data-source.ts`                                          |
| -------------------- | --------------------------------------------------- | --------------------------------------------------------------------------- |
| Used by              | the running app (`@nestjs/typeorm`)                 | the migration CLI and the seed script only                                  |
| Reads config through | `ConfigService` (validated)                         | `process.env` after `loadEnv()`, because plain scripts have no DI container |
| `synchronize`        | `DB_SYNC=true` and not production (default `false`) | always `false`                                                              |
| Migrations           | none registered, `migrationsRun: false`             | this is the migration runner                                                |
| Query logging        | errors, warnings and migrations; never queries      | same                                                                        |

Both read the same env file (`.env`, or `.env.test.local` under `NODE_ENV=test`), and real environment variables win over it.

`data-source.ts` finds entities and migrations relative to its own location (`import.meta.dirname`), so one definition works from `src/` through `tsx` and from `dist/` through plain `node`:

```text
src/core/database/data-source.ts   ->  src/**/*.entity.ts,   src/database/migrations/*.ts
dist/core/database/data-source.js  ->  dist/**/*.entity.js,  dist/database/migrations/*.js
```

That's why compiled migrations mirror `src/database/`, and why `pnpm run build` produces `dist/database/migrations/`.

## Conventions

- **Base entity.** `src/common/entities/base.entity.ts` gives every entity a UUIDv7 `id` (assigned in `@BeforeInsert`) plus `createdAt`, `updatedAt` and `deletedAt` for soft deletes.
- **Every column declares an explicit `type`**, for example `@Column({ type: "varchar" })`. SWC, tsx and esbuild don't emit decorator metadata, so TypeORM can't infer it. Missing types show up as `Object` or as schema errors under tests and scripts.
- **Unique columns on soft-deletable tables use a partial index.** `users.email` is unique only `WHERE "deletedAt" IS NULL`, so deleting an account frees its address.
- **Migrations and seeds don't use Nest DI.** They run from the CLI.
- **Entities register automatically** (`autoLoadEntities: true`), but a module still needs `TypeOrmModule.forFeature([Entity])` to inject the repository.

## Why migrations don't run at boot

If every replica ran pending migrations on startup, a rolling deploy of N replicas would start N copies of the same migration against one database. So migrations are a separate deploy step that finishes before the new code takes traffic.

```mermaid
flowchart LR
    build[Build image] --> mig["Run migrations<br/>(one job)"]
    mig -- success --> roll[Roll out app replicas]
    mig -- failure --> stop([Stop the deploy])
```

The reasoning is in [ADR 3](../adr/0003-explicit-migrations-not-boot-time-sync.md).

## Pool size and TLS

- `DB_MAX_CONNECTIONS` sets the pool size (1 to 100), and `DB_CONNECT_TIMEOUT` is in seconds. Keep `DB_MAX_CONNECTIONS` times the number of replicas below the database's connection limit, with headroom for migrations and admin sessions.
- `DB_ENABLE_SSL` defaults to `true`. `.env.example` sets it to `false` because the Compose database doesn't terminate TLS. See [Security](../operations/security.md#database-tls).

## Housekeeping

The app never purges `refresh_tokens` or `one_time_tokens`. Schedule a delete of old rows. See [Authentication](authentication.md#trade-offs).
