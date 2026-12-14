# Scripts

Commands defined in `package.json`. Run them with `pnpm run <script>`. The [Makefile](makefile.md) wraps most of them and adds workflows such as `make setup`.

## Run

| Script        | Command                      | Description                                                        |
| ------------- | ---------------------------- | ------------------------------------------------------------------ |
| `start:dev`   | `nest start --watch`         | Watch mode                                                         |
| `start:debug` | `nest start --debug --watch` | Watch mode with the Node inspector                                 |
| `build`       | `nest build`                 | Compile to `dist/`. Also copies the i18n files and email templates |
| `start`       | `nest start`                 | Run without watching                                               |
| `start:prod`  | `node dist/main`             | Run the compiled app. Run `build` first                            |

## Quality

| Script       | Command                                      | Description                                     |
| ------------ | -------------------------------------------- | ----------------------------------------------- |
| `lint`       | `ultracite check`                            | Biome lint and format check through Ultracite   |
| `lint:fix`   | `ultracite fix`                              | Apply fixes                                     |
| `typecheck`  | `tsc -p tsconfig.test.json`                  | Type-check `src/` and `test/` with TypeScript 7 |
| `test`       | `vitest run`                                 | Unit tests, once                                |
| `test:watch` | `vitest`                                     | Unit tests in watch mode                        |
| `test:cov`   | `vitest run --coverage`                      | Unit tests with coverage thresholds             |
| `test:debug` | `vitest --inspect-brk --inspect ...`         | Unit tests with the Node inspector              |
| `test:e2e`   | `vitest run --config ./vitest.config.e2e.ts` | End-to-end tests. Needs Postgres and Redis      |

## Database

| Script               | Description                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------ |
| `typeorm`            | The TypeORM CLI through `tsx`, using `src/core/database/data-source.ts`                                |
| `typeorm:prod`       | The TypeORM CLI through `node`, using `dist/core/database/data-source.js`                              |
| `migration:generate` | Generate a migration from entity changes: `pnpm run migration:generate src/database/migrations/<name>` |
| `migration:create`   | Create an empty migration: `pnpm run migration:create src/database/migrations/<name>`                  |
| `migration:run`      | Apply pending migrations                                                                               |
| `migration:run:prod` | Apply pending migrations from `dist/` with plain `node`                                                |
| `migration:revert`   | Roll back the last migration                                                                           |
| `migration:show`     | List migrations and whether they are applied                                                           |
| `migration:check`    | Exit non-zero if entities and migrations have drifted apart                                            |
| `seed`               | Create the admin user from `SEED_ADMIN_*` (idempotent), from `src/` through `tsx`                      |
| `seed:prod`          | The same, from `dist/` through `node`                                                                  |

See [Database and migrations](../guides/database-and-migrations.md).

## Docker

| Script        | Command                  | Description                             |
| ------------- | ------------------------ | --------------------------------------- |
| `docker:up`   | `docker compose up -d`   | Start the local infrastructure (no app) |
| `docker:down` | `docker compose down`    | Stop it                                 |
| `docker:logs` | `docker compose logs -f` | Follow the logs                         |

To run the migrator and the app in Compose as well: `docker compose --profile app up -d --build`. See [Docker](../operations/docker.md).

## Tooling

| Script    | Command | Description                                 |
| --------- | ------- | ------------------------------------------- |
| `prepare` | `husky` | Installs the Git hooks after `pnpm install` |

## Git hooks

| Hook         | What it does                                                                                                                                                         |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pre-commit` | Checks the branch name, then runs `lint-staged`, which runs `ultracite fix` on staged `js`, `jsx`, `ts`, `tsx`, `json`, `jsonc`, `css`, `scss`, `md` and `mdx` files |
| `commit-msg` | Runs Commitlint, which enforces Conventional Commits                                                                                                                 |
| `pre-push`   | Prints the `tsc` version, then runs `typecheck` and `test`                                                                                                           |

See [Development workflow](../contributing/development-workflow.md).

## Files in `scripts/`

| File            | Purpose                                                                                                               |
| --------------- | --------------------------------------------------------------------------------------------------------------------- |
| `check-pins.sh` | Checks that every Node and pnpm pin agrees. `--runtime` also compares your installed versions (used by `make doctor`) |
