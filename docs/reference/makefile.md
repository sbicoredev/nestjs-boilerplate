# Makefile

Developer entry points. Every target is a thin wrapper over a `package.json` script or a `docker` command, so nothing here is required. It is just the documented way to run them. Run `make` or `make help` for the list.

Variables you can override: `PNPM` (default `pnpm`) and `IMAGE` (default `nestjs-boilerplate:local`). `NODE_VERSION` and `PNPM_VERSION` are read from `.node-version` and `package.json`.

## Setup

| Target        | Does                                                                                           |
| ------------- | ---------------------------------------------------------------------------------------------- |
| `doctor`      | Checks Node and pnpm against the pins and that the pins agree. Notes whether Docker is present |
| `setup`       | `doctor`, `install`, then creates `.env` and `.env.test.local` from the examples if missing    |
| `install`     | `pnpm install --frozen-lockfile`                                                               |
| `gen-secrets` | Prints a fresh `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`                                    |

## Run

| Target  | Does                                                                        |
| ------- | --------------------------------------------------------------------------- |
| `dev`   | `pnpm run start:dev`. Needs `make docker-up` and `make migration-run` first |
| `debug` | Watch mode with the Node inspector                                          |
| `build` | `pnpm run build`                                                            |
| `start` | Builds, then runs `node dist/main`                                          |

## Quality

| Target       | Does                                                                                                             |
| ------------ | ---------------------------------------------------------------------------------------------------------------- |
| `lint`       | `pnpm run lint`                                                                                                  |
| `lint-fix`   | `pnpm run lint:fix`                                                                                              |
| `typecheck`  | Prints `tsc -v`, then `pnpm run typecheck`                                                                       |
| `test`       | Unit tests                                                                                                       |
| `test-watch` | Unit tests in watch mode                                                                                         |
| `cov`        | Unit tests with coverage thresholds                                                                              |
| `e2e`        | Applies migrations to the test database, then runs the e2e suite. Needs `.env.test.local`                        |
| `check`      | `lint`, `typecheck` and `test`. The fast local gate                                                              |
| `ci`         | Pins, `lint`, `typecheck`, `cov`, `build`, `e2e` and the migration drift check. Everything CI runs except Docker |

## Database

| Target             | Does                                                                        |
| ------------------ | --------------------------------------------------------------------------- |
| `migration-new`    | Create an empty migration: `make migration-new NAME=add-foo`                |
| `migration-gen`    | Generate a migration from entity changes: `make migration-gen NAME=add-foo` |
| `migration-run`    | Apply pending migrations                                                    |
| `migration-revert` | Revert the last migration                                                   |
| `migration-show`   | List migrations and their status                                            |
| `migration-check`  | Fail if entities and migrations have drifted                                |
| `seed`             | Create the admin user from `SEED_ADMIN_*`                                   |

## Docker

| Target           | Does                                                                                |
| ---------------- | ----------------------------------------------------------------------------------- |
| `docker-up`      | Start Postgres, Valkey, RedisInsight, Mailpit and Grafana                           |
| `docker-down`    | Stop the stack, keep the volumes                                                    |
| `docker-logs`    | Follow the logs                                                                     |
| `docker-ps`      | Show the stack's containers, including the `app` profile                            |
| `docker-reset`   | **Delete all volumes**, including the database, and start fresh. Requires `FORCE=1` |
| `docker-build`   | Build the production image with the pinned Node and pnpm versions                   |
| `docker-run`     | Run migrations, then the built app (profile `app`). Needs real JWT secrets          |
| `docker-migrate` | Run only the migrations with the production image (profile `migrate`)               |

## Maintenance

| Target      | Does                                |
| ----------- | ----------------------------------- |
| `clean`     | Remove `dist/` and `coverage/`      |
| `distclean` | `clean`, and remove `node_modules/` |
| `audit`     | `pnpm audit --audit-level=high`     |
| `outdated`  | List outdated dependencies          |
