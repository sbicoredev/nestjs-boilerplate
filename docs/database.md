# Database & Migrations

## Stack

PostgreSQL (18 in Docker Compose and CI) through TypeORM, connected with a single `DB_URL`.
MySQL/MariaDB are accepted by `DB_TYPE`, but the shipped migration and CI target Postgres.

There are **two TypeORM setups**; know which is which:

|                  | `core/database/database.module.ts`                  | `core/database/data-source.ts`                                      |
| ---------------- | --------------------------------------------------- | ------------------------------------------------------------------- |
| Used by          | the running app (`@nestjs/typeorm`)                 | the migration CLI and the seed script only                          |
| Reads config via | `ConfigService` (validated)                         | `process.env` after `loadEnv()` (no DI container in a plain script) |
| `synchronize`    | `DB_SYNC=true` and not production (default `false`) | always `false`                                                      |
| Migrations       | none registered, `migrationsRun: false`             | this _is_ the migration runner                                      |
| Query logging    | errors, warnings, migrations (never queries)        | same                                                                |

Both read the same env file (`.env`, or `.env.test.local` under `NODE_ENV=test`) and real
environment variables win over it.

`data-source.ts` resolves entities and migrations relative to **its own location**
(`import.meta.dirname`), so one definition works from `src/` (via `tsx`) and from `dist/`
(via plain `node`):

```text
src/core/database/data-source.ts   -> src/**/*.entity.ts, src/database/migrations/*.ts
dist/core/database/data-source.js  -> dist/**/*.entity.js, dist/database/migrations/*.js
```

The compiled migrations therefore mirror `src/database/`, and `pnpm run build` produces
`dist/database/migrations/`.

## Conventions

- **Base entity** (`common/entities/base.entity.ts`): `id` is a UUIDv7 assigned in
  `@BeforeInsert`, plus `createdAt`, `updatedAt` and `deletedAt` (soft delete).
- **Every column declares an explicit `type`** (`@Column({ type: "varchar" })`). Tests and
  dev tools (SWC, tsx, esbuild) do not emit decorator metadata, so TypeORM cannot infer it.
- Uniqueness on soft-deletable rows uses a partial index (`users.email` is unique only
  `WHERE "deletedAt" IS NULL`), so a deleted account frees its address.
- Migration and seed scripts must not use Nest DI.

## Why migrations aren't run automatically at boot

If every replica ran pending migrations on startup, a rolling deploy with N replicas would
race N copies of the same migration. Migrations are a distinct deploy step, run before the
new code receives traffic ([ADR-0003](./adr/0003-explicit-migrations-not-boot-time-sync.md)).

## Writing a migration

```bash
make migration-gen NAME=add-foo     # diff entities against the database
make migration-new NAME=add-foo     # empty file to hand-write
# or: pnpm run migration:generate src/database/migrations/add-foo
```

Always **read the generated SQL**: a column rename is generated as drop + add and loses
data. Then:

```bash
make migration-run       # apply pending migrations (pnpm run migration:run)
make migration-revert    # roll back the last one
make migration-show      # applied / pending
make migration-check     # exit 1 if entities and migrations have drifted
```

`migration:check` runs `migration:generate ... --check`, which writes nothing and exits
non-zero (printing the SQL) when someone changed an entity without generating a migration.
CI runs it against a database with all migrations applied.

## Running migrations in production

The runtime image has no `pnpm`, `tsx` or sources, so use the compiled data source:

```bash
node node_modules/typeorm/cli.js -d dist/core/database/data-source.js migration:run
# the same thing, where pnpm exists:  pnpm run migration:run:prod
```

Compose runs it as the `migrate` service; see [Deployment](./deployment.md).

## Seeding

`pnpm run seed` (or `make seed`; `seed:prod` from `dist/`) creates the admin user from
`SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` (at least 10 characters) and `SEED_ADMIN_NAME`.
It is idempotent (`created`, then `unchanged`), uses `data-source.ts` rather than Nest, and
never prints the hash.

## Adding an entity

1. Define it in your module, e.g. `src/modules/<feature>/entities/<name>.entity.ts`, extending
   `BaseEntity`; see `modules/todo/entities/todo.entity.ts`.
2. `autoLoadEntities: true` registers it; you still need
   `TypeOrmModule.forFeature([Entity])` in the module to inject its `Repository`.
3. Generate a migration (`make migration-gen NAME=...`), review it, commit it.

## Connection pooling & timeouts

`DB_MAX_CONNECTIONS` (pool size, 1-100) and `DB_CONNECT_TIMEOUT` (seconds). Keep
`DB_MAX_CONNECTIONS x replicas` below your database's connection limit, with headroom for
migrations and admin sessions. `DB_ENABLE_SSL` defaults to **true**; the compose database
does not terminate TLS, so `.env.example` sets it to `false`. See
[`SECURITY.md`](../SECURITY.md#database-tls-db_enable_ssl-db_ssl_reject_unauthorized).

## Housekeeping

`refresh_tokens` and `one_time_tokens` are never purged by the app; schedule a delete of
old rows ([Authentication](./authentication.md#known-trade-offs)).
