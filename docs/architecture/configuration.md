# Configuration

Every setting comes from an environment variable, is read through a typed class and is validated before the app starts. For the list of variables, see [Environment variables](../reference/environment-variables.md).

## How it works

Each domain is a `class-validator` class in `src/configs/<domain>.config.ts`, registered with `registerAs()` from `@nestjs/config`. The domains are `app`, `database`, `redis`, `cache`, `ratelimiter`, `email`, `auth` and `queue`.

```mermaid
flowchart LR
    env[".env or .env.test.local"] -->|loadEnv, never overrides| penv[process.env]
    real[Real environment variables] --> penv
    penv -->|plainToInstance + validateSync| cls[Config class per domain]
    cls -->|throws on failure| crash([Boot fails with the property and constraint])
    cls -->|valid| svc[ConfigService]
```

1. **Load.** `loadEnv()` in `src/common/utils/load-env.ts` reads `.env`, or `.env.test.local` when `NODE_ENV=test`, into `process.env`. It never overrides a variable that is already set, so real environment variables always beat the file. A missing file is fine, which is how containers run. `${VAR}` references are expanded with `dotenv-expand`, pinned to exactly 13.0.0. From 1000.0.0 on, that package also runs `$(command)` substitutions found in env values, which a config loader should not do implicitly. Review the changelog before moving the pin. The same function is used by `ConfigModule`, the OpenTelemetry bootstrap, the migration `DataSource` and the seed script, so they can't disagree.
2. **Validate.** Each domain's factory calls `validatedConfig(process.env, Class)` (`plainToInstance` plus `validateSync`). Any failure throws and the boot stops, with a message naming the property and the constraint.
3. **Access.** `ConfigModule.forRoot({ cache: true, isGlobal: true, skipProcessEnv: true })` serves the validated objects through `ConfigService`. `skipProcessEnv` only means `ConfigService` won't hand out raw variables. Code reads typed domain objects instead.

The result is that a bad variable is a clear crash at boot, not an `undefined` three services deep. The reasoning is in [ADR 1](../adr/0001-typed-validated-config-per-domain.md).

## Reading config in code

Inject the domain's typed config with its `KEY`. Every config is read this way, in services, guards and interceptors as well as in module factories, so there is one idiom and the compiler knows each field's type:

```ts
constructor(
  @Inject(appConfig.KEY)
  private readonly appConfigs: ConfigType<typeof appConfig>
) {}

someMethod() {
  const { prefix } = this.appConfigs;
}
```

In a module factory, inject the `KEY` and type the parameter with `Configurations`, a map from each token to its config class (`src/configs/configurations.ts`):

```ts
useFactory: (dbCfg: Configurations["database"]) => ({ url: dbCfg.url }),
inject: [databaseConfig.KEY],
```

During bootstrap, where there is no constructor, ask the app for the same key: `app.get<ConfigType<typeof appConfig>>(appConfig.KEY)`.

Don't use `ConfigService.get("app.prefix")` string paths: nothing checks the path at compile time, and `skipProcessEnv` means it can't reach raw variables anyway. Don't read `process.env` outside `src/configs/` either: the lint rule `style/noProcessEnv` fails on it. The allowlist in `biome.jsonc` covers only code that runs before configs exist or without a DI container (the env loader, the migration `DataSource`, the seeds, the OpenTelemetry bootstrap and its auto-trace switches), plus tests. `EmailModule` reads `QUEUE_WORKER_ENABLED` through the `env` argument `ConditionalModule` hands it, with `readBooleanEnv()`.

## Adding a value to an existing domain

1. Add the field to `src/configs/<domain>.config.ts` with `@Expose({ name: "ENV_VAR_NAME" })` and the `class-validator` decorators. Add `@IsOptional()` and a default unless the value is required.
2. For booleans, use `@AsBoolean()` (`src/common/decorators/as-boolean.decorator.ts`). Env values are strings, and `@IsBoolean()` alone won't turn `"false"` into `false`. `@AsBoolean()` reads `true/false`, `1/0`, `yes/no` and `on/off`, and leaves anything else unchanged so `@IsBoolean()` rejects it. Code that runs outside the validated config (the migration `DataSource`, the OpenTelemetry bootstrap, `EmailModule`) uses `readBooleanEnv()` from `src/common/utils/parse-boolean.ts`, which throws on an unrecognised value. Don't compare env strings to `"true"` or `"false"` yourself.
3. Document it in `.env.example` with a comment and its default. If e2e tests or the container need it, add it to `.env.test.local.example` and `.env.docker` too.
4. Extend the matching `*.config.spec.ts`. `src/configs/database.config.spec.ts` shows the pattern: defaults, required versus optional, coercion and ranges.
5. Add it to [Environment variables](../reference/environment-variables.md).

## Adding a new domain

1. Create `src/configs/<domain>.config.ts`, following an existing file.
2. Add its token to `src/common/constants/config.ts`.
3. Add it to the `Configurations` type in `src/configs/configurations.ts`.
4. Register it in `ConfigModule.forRoot({ load: [...] })` in `CoreModule`.

## Domains

| Domain       | Token         | File                    | Covers                                                            |
| ------------ | ------------- | ----------------------- | ----------------------------------------------------------------- |
| App          | `app`         | `app.config.ts`         | environment, port, prefix, CORS, trust proxy, logging             |
| Database     | `database`    | `database.config.ts`    | `DB_URL`, pool size, TLS                                          |
| Redis        | `redis`       | `redis.config.ts`       | `REDIS_URL`, connect timeout                                      |
| Cache        | `cache`       | `cache.config.ts`       | TTL, LRU size, Redis database index                               |
| Rate limiter | `ratelimiter` | `ratelimiter.config.ts` | enabled, window, limit, block duration, fail mode, database index |
| Email        | `email`       | `email.config.ts`       | provider, sender, SMTP URL, SendGrid key                          |
| Auth         | `auth`        | `auth.config.ts`        | JWT secrets and TTLs, issuer, `FRONTEND_URL`, one-time-token TTLs |
| Queue        | `queue`       | `queue.config.ts`       | database index, key prefix, worker switch, concurrency            |

## Behaviour that isn't obvious from the variable name

- **`APP_CORS_ORIGINS`** goes through `resolveCorsOrigin()`. It adds the `127.0.0.1` twin of any `localhost` origin and nothing else. It does not invent `www.` variants, so list every origin you want. The default is closed.
- **`APP_TRUST_PROXY`** goes through `resolveTrustProxy()`. It accepts `true`, `false`, a number, a comma-separated list, or a keyword or CIDR such as `loopback`, and passes the result to Express's `trust proxy` setting. It is never hardcoded to `true`. See [Security](../operations/security.md#trusted-proxy).
- **`DB_ENABLE_SSL`** defaults to `true`, because most managed Postgres providers require TLS. `.env.example` sets it to `false` only because the Compose database doesn't terminate TLS.
- **`JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`** have two extra rules beyond length: they must differ, and when `NODE_ENV` is `production` or `staging` a value containing `change-me`, or either of the two secrets that earlier revisions of `.env.example` shipped, is refused. `FRONTEND_URL` loses any trailing slashes.
- **`QUEUE_WORKER_ENABLED`** is not part of `QueueConfig`. `ConditionalModule.registerWhen` in `EmailModule` reads it straight from `process.env`, because modules are registered before config providers exist, and it uses `readBooleanEnv()` like the other early readers, so a value it can't read stops the boot.
- **`APP_PREFIX`** defaults to the kebab-cased `APP_NAME`. It prefixes cache keys, so apps sharing one Redis don't collide.

## Env files

| File                      | Used for                                                                          |
| ------------------------- | --------------------------------------------------------------------------------- |
| `.env.example`            | Local development. `make setup` copies it to `.env`                               |
| `.env.test.local.example` | End-to-end tests. Copied to `.env.test.local`, which is read when `NODE_ENV=test` |
| `.env.docker`             | The `app` and `migrate` Compose services. Service hostnames, no secrets           |
