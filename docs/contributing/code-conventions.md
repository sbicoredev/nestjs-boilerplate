# Code conventions

The rules this codebase follows and why. TypeScript and Biome enforce most of them. Review enforces the rest.

## Tooling

- **Formatter and linter:** Biome through [Ultracite](https://ultracite.dev). `make lint` checks and `make lint-fix` repairs. There is no ESLint or Prettier config.
- **TypeScript:** strict mode with `noUncheckedIndexedAccess` and `noImplicitReturns`. Treat the type checker as a reviewer. See [Configuration files](../reference/configuration-files.md#typescript).
- **Imports end in `.js`.** Biome's `useImportExtensions` is an error, so relative imports are written `./foo.js` even in TypeScript files.
- **Imports are ordered automatically:** Node and URL imports, packages, `~/` aliases, then relative paths, with blank lines between groups.
- **Use the `~/` alias** for imports that cross folders, instead of long relative paths.

## Structure

- **`core/` never imports from `modules/`.** See [Project structure](../getting-started/project-structure.md#the-dependency-rule).
- **Keep controllers thin.** Validate with DTOs, delegate to a service, return the result.
- **Services return entities.** Controllers map them to response DTOs, and `ClassSerializerInterceptor` applies `@Exclude()`.
- **Put tests next to the code** as `<file>.spec.ts`. HTTP semantics go in `test/*.e2e-spec.ts`.
- **Keep interceptor order in `AppModule`.** The HTTP cache must stay outside the serializer.

## Configuration

1. Read settings through a config class in `src/configs/`, not `process.env`. The only exceptions are `loadEnv()`, the migration `DataSource` and the seed script, which run outside Nest.
2. Validate every field with `class-validator`, and give optional fields a default.
3. Use `@AsBoolean()` for boolean variables.
4. Document every variable in `.env.example`.
5. Never hardcode `APP_TRUST_PROXY` to `true`.

## Data

1. Extend `BaseEntity`.
2. Give every `@Column` an explicit `type`.
3. Use a partial unique index on soft-deletable tables.
4. Change the schema with a reviewed migration. Never use `synchronize` outside local experiments.
5. Don't use Nest DI in migrations or seed scripts.
6. Scope every query for user-owned data by the owner id, and put the owner id in any cache key for it.

## HTTP and errors

1. Routes are private by default. Add `@Public()` deliberately, and `@Roles()` for restricted ones.
2. Put `ParseUUIDPipe` on `:id` parameters.
3. Throw standard Nest exceptions. For errors a client needs to handle, include a domain error from a `<feature>-errors.ts` file with a stable `code`.
4. Never build the Problem Details body yourself. The global filter does it.
5. Whitelist sortable columns in list DTOs.
6. Document public behaviour with `@nestjs/swagger` decorators.

## Redis-backed code

1. Treat Redis as optional. A failure must degrade, not return a 500, unless the operator opts in (as with `RATE_LIMIT_FAIL_OPEN=false`).
2. Give every Redis call a bounded wait. The cache and rate-limit clients use `disableOfflineQueue: true`, and the queue producer has a 3 second timeout.
3. Log a warning when you skip something because Redis is down, and rate-limit the warning if it could flood the logs.
4. Don't put secrets in queue payloads. See [Queues](../architecture/queues.md#security).

## Logging

1. Don't log secrets, tokens, passwords or personal data. The redaction list only covers inbound request bodies and headers.
2. Inject `Logger` from `@nestjs/common` instead of calling `new Logger(...)`.
3. Log 5xx with a stack. The global filter already does.

## Tests

1. Every non-trivial file gets a spec.
2. Mock the layer below in unit tests. Use real Postgres and Redis in e2e tests.
3. Anything about status codes, guards, headers or ordering is an e2e test.
4. Don't chase 100 % coverage on wiring code.

## Commits and branches

Conventional Commits, and branch names of the form `<type>/<description>`. See [Development workflow](development-workflow.md).
