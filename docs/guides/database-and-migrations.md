# Database and migrations

How to change the schema, run migrations and seed data. For how the two TypeORM setups differ and why migrations don't run at boot, see [Data layer](../architecture/data-layer.md).

## Add or change an entity

1. Define the entity in your module, for example `src/modules/<feature>/entities/<name>.entity.ts`, extending `BaseEntity`. `src/modules/todo/entities/todo.entity.ts` is the reference.
2. Give every `@Column` an explicit `type`.
3. Add `TypeOrmModule.forFeature([Entity])` to the module so you can inject its `Repository`. Registering the entity itself is automatic.
4. Generate a migration, read it, and commit it with the entity.

## Write a migration

```bash
make migration-gen NAME=add-foo     # diff the entities against the database
make migration-new NAME=add-foo     # an empty file to write by hand
# without make:
pnpm run migration:generate src/database/migrations/add-foo
```

Read the generated SQL before you commit. TypeORM generates a column rename as a drop and an add, which loses the data.

Then apply it and manage it with:

```bash
make migration-run       # apply pending migrations
make migration-revert    # roll back the last one
make migration-show      # applied and pending
make migration-check     # exit 1 if entities and migrations have drifted
```

`migration:check` runs `migration:generate ... --check`. It writes nothing, prints the missing SQL and exits non-zero if someone changed an entity without generating a migration. CI runs it against a database with every migration applied.

## Run migrations in production

The runtime image has no `pnpm`, `tsx` or sources, so it uses the compiled data source:

```bash
node node_modules/typeorm/cli.js -d dist/core/database/data-source.js migration:run
# where pnpm exists, the same thing:
pnpm run migration:run:prod
```

Compose runs this as the `migrate` service. See [Deployment](../operations/deployment.md#migrations).

## Seeding

`make seed` (`pnpm run seed`, or `seed:prod` from `dist/`) creates the admin user from three variables:

| Variable              | Notes                  |
| --------------------- | ---------------------- |
| `SEED_ADMIN_EMAIL`    |                        |
| `SEED_ADMIN_PASSWORD` | at least 10 characters |
| `SEED_ADMIN_NAME`     |                        |

The seed is idempotent. It reports `created` the first time, `promoted` if the user already existed without the admin role (their password is left alone), and `unchanged` when nothing needed doing. It uses `data-source.ts` instead of Nest, and never prints the hash.

In the production image, run `node dist/database/seeds/run-seed.js`.

## Tips

- Keep migrations small and reviewable. One schema change per migration.
- Never edit a migration that has already run anywhere other than your machine. Write a new one.
- For a test database, run `NODE_ENV=test pnpm run migration:run`. `make e2e` does this for you.
