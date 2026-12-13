# Configuration

## How it works

Every configuration domain is a `class-validator`-decorated class in
`src/configs/*.config.ts`, registered with `@nestjs/config`'s `registerAs()`. Domains:
`app`, `database`, `redis`, `cache`, `ratelimiter`, `email`, `auth`, `queue`.

1. **Loading.** `loadEnv()` (`common/utils/load-env.ts`) reads the env file into
   `process.env`: `.env`, or `.env.test.local` when `NODE_ENV=test`. It never overrides a
   variable that is already set, so **real environment variables always win** over the
   file, and a missing file is fine (containers configure themselves through the
   environment). `${VAR}` references are expanded (`dotenv-expand`). The same function is
   used by `ConfigModule`, the OpenTelemetry bootstrap (`load-env.side-effect.ts`, which
   must be imported first), the migration `DataSource` and the seed script, so they can
   never disagree.
2. **Validation.** Each domain's factory runs `validatedConfig(process.env, Class)`
   (`common/utils/validate-config.ts`: `plainToInstance` + `validateSync`), which **throws**
   and crashes the boot when anything fails.
3. **Access.** `ConfigModule.forRoot({ cache: true, isGlobal: true, skipProcessEnv: true })`
   exposes the validated domains through `ConfigService`. `skipProcessEnv: true` only means
   `ConfigService` does not hand out raw variables; code reads typed domain objects.

A missing or malformed variable is therefore a boot-time crash with a readable message,
not a runtime `undefined` three services deep.

## Consuming config

Inject `ConfigService<Configurations, true>` (the `Configurations` type in
`common/types.ts` maps each token to its config class) and use
`.get('domain.field', { infer: true })`, or inject a domain's `KEY`
directly in a factory:

```ts
// in a *Async module factory
useFactory: (dbCfg: Configurations["database"]) => ({ url: dbCfg.url }),
inject: [databaseConfig.KEY],
```

```ts
// in an injectable service
constructor(private readonly config: ConfigService<Configurations, true>) {}
someMethod() {
  const prefix = this.config.get("app.prefix", { infer: true });
}
```

## Adding a new config value

1. Add the field to the relevant class in `src/configs/<domain>.config.ts`
   with `@Expose({ name: "ENV_VAR_NAME" })` and the appropriate
   `class-validator` decorators. Give it a sensible default with
   `@IsOptional()` unless it must be required.
2. For boolean env vars, use the `@AsBoolean()` decorator
   (`common/decorators/as-boolean.decorator.ts`) — env vars are strings,
   and `@IsBoolean()` alone won't coerce `"true"`/`"false"` for you.
3. Document it in `.env.example` with a comment on what it does and its
   default.
4. Add/extend the matching `*.config.spec.ts` test — see the pattern in
   `src/configs/database.config.spec.ts`: assert the default, assert
   required-ness (or lack of it), assert type coercion, assert range
   validation.

## Adding a new config domain

If you're adding a whole new subsystem (not just a field on an existing
one):

1. Create `src/configs/<domain>.config.ts`, following an existing file's
   shape.
2. Add its token to `common/constants/config.ts`.
3. Add it to the `Configurations` type in `common/types.ts`.
4. Register it in `CoreModule`'s `ConfigModule.forRoot({ load: [...] })`.

## Reference: current config domains

| Domain       | Token         | File                    | Key fields                                                                                   |
| ------------ | ------------- | ----------------------- | -------------------------------------------------------------------------------------------- |
| App          | `app`         | `app.config.ts`         | environment, port, prefix, CORS, trust proxy, logging                                        |
| Database     | `database`    | `database.config.ts`    | `DB_URL`, pool size, `DB_ENABLE_SSL`                                                         |
| Redis        | `redis`       | `redis.config.ts`       | `REDIS_URL`, connect timeout                                                                 |
| Cache        | `cache`       | `cache.config.ts`       | TTL, LRU size, Redis DB index                                                                |
| Rate limiter | `ratelimiter` | `ratelimiter.config.ts` | enabled, TTL, limit, block duration, fail-open, Redis DB index                               |
| Email        | `email`       | `email.config.ts`       | provider, from address/name, SMTP URL, SendGrid key                                          |
| Auth         | `auth`        | `auth.config.ts`        | `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, TTLs, issuer, `FRONTEND_URL`, one-time-token TTLs |
| Queue        | `queue`       | `queue.config.ts`       | `QUEUE_DB`, `QUEUE_PREFIX`, `QUEUE_WORKER_ENABLED`, `QUEUE_CONCURRENCY`                      |

## Notable patterns worth knowing about

- **`AppConfig.corsOrigins`** goes through `resolveCorsOrigin()`, which
  auto-adds the `127.0.0.1` equivalent of any `localhost` origin. It does **not** invent
  `www.` variants: list every origin you want to allow. The default is closed.
- **`AppConfig.trustProxy`** goes through `resolveTrustProxy()`, parsing
  `"true"/"false"`, a bare number, a comma-separated list, or a raw string
  (CIDR/keyword like `loopback`) — passed straight to Express's `trust
proxy` setting. See [`SECURITY.md`](../SECURITY.md#trusted-proxy-app_trust_proxy)
  for why this is never hardcoded `true`.
- **`DatabaseConfig.enableSSL`** defaults to `true` (most managed Postgres
  providers require TLS); `.env.example` sets it `false` only because the
  bundled `docker-compose.yaml` Postgres doesn't terminate TLS locally.
- **`AuthConfig`** has two cross-field rules beyond per-field validation: the two JWT
  secrets must differ, and with `NODE_ENV` `production` or `staging` a secret containing
  `change-me` is refused. `FRONTEND_URL` loses trailing slashes.
- **`QUEUE_WORKER_ENABLED`** is also read directly from `process.env` by
  `ConditionalModule.registerWhen` in `EmailModule` (module registration happens before
  config providers exist); `false`, `0`, `no` and `off` disable the worker.
- Env files: `.env.example` (development), `.env.test.local.example` (e2e),
  `.env.docker` (Compose `app`/`migrate`; secrets are supplied by your shell or `.env`).
