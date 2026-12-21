# Environment variables

Copy `.env.example` to `.env` (`make setup` does it). Every variable is validated at boot by the classes in `src/configs/`, so a missing or malformed value stops the app with a readable error. Real environment variables always win over the file. For how loading works, see [Configuration](../architecture/configuration.md).

"Required" means the app won't boot without it. Booleans accept `true`/`false`, `1`/`0`, `yes`/`no` and `on`/`off` (any case). Any other value stops the app from booting, so a typo can't silently turn off TLS or rate limiting. Durations are in seconds unless noted.

## Application

| Variable                   | Required | Default                                  | Description                                                                                                                                                                   |
| -------------------------- | -------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                 | no       | `development`                            | `development`, `staging`, `production` or `test`. Enables the docs UI (development), and strict secret checks (production, staging)                                           |
| `APP_NAME`                 | no       | `NestJS App`                             | Display name, used in the API docs and as the OpenTelemetry service name in `.env.example`                                                                                    |
| `APP_PREFIX`               | no       | kebab-case of `APP_NAME`                 | Prefix for cache keys, so apps sharing a Redis don't collide                                                                                                                  |
| `APP_VERSION`              | no       | `0.0.1`                                  | Reported application version                                                                                                                                                  |
| `APP_PORT`                 | no       | `3000`                                   | Port to listen on (1 to 65535)                                                                                                                                                |
| `APP_ROUTE_PREFIX`         | no       | `/api`                                   | Global route prefix. The probe routes stay at the root                                                                                                                        |
| `APP_TRUST_PROXY`          | no       | `false`                                  | Express `trust proxy`: `true`, `false`, a number, a comma-separated list, or a keyword such as `loopback`. See [Security](../operations/security.md#trusted-proxy)            |
| `APP_CORS_ORIGINS`         | no       | closed (`false`)                         | Comma-separated list of allowed origins. The `127.0.0.1` twin of a `localhost` origin is added automatically                                                                  |
| `APP_CORS_ALLOWED_METHODS` | no       | `GET,POST,PATCH,PUT,DELETE,OPTIONS,HEAD` | Allowed CORS methods                                                                                                                                                          |
| `APP_LOG_LEVEL`            | no       | `info`                                   | `trace`, `debug`, `info`, `warn`, `error` or `fatal`                                                                                                                          |
| `APP_LOG_SERVICE`          | no       | `console`                                | `console` pretty-prints (development only). `json` writes JSON lines to stdout (production). `opentelemetry` is `json` plus OTLP log export                                   |
| `APP_FALLBACK_LANGUAGE`    | no       | `en`                                     | Locale used when none matches. See [Internationalization](../guides/internationalization.md)                                                                                  |
| `APP_DEBUG`                | no       | `false`                                  | When `true`, request logs include the request body. Only the fields listed in [Observability](../operations/observability.md#logging) are redacted. Keep it off in production |

## Database

| Variable                     | Required | Default | Description                                                                                                    |
| ---------------------------- | -------- | ------- | -------------------------------------------------------------------------------------------------------------- |
| `DB_URL`                     | yes      |         | Connection string, for example `postgres://postgres:postgres@127.0.0.1:5432/nestjs-boilerplate-dev`            |
| `DB_MAX_CONNECTIONS`         | no       | `10`    | Pool size (1 to 100)                                                                                           |
| `DB_CONNECT_TIMEOUT`         | no       | `10`    | Connect timeout (1 to 100)                                                                                     |
| `DB_ENABLE_SSL`              | no       | `true`  | Use TLS. `.env.example` sets `false` because the Compose database has no TLS                                   |
| `DB_SSL_REJECT_UNAUTHORIZED` | no       | `true`  | Verify the server certificate chain. Set `false` for a provider whose certificate doesn't chain to a public CA |

## Redis

| Variable                | Required | Default | Description                                                                                                                                                                                                                       |
| ----------------------- | -------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `REDIS_URL`             | yes      |         | `redis[s]://[user:password@]host:port`. Each feature picks its own database index (`CACHE_DB`, `RATELIMIT_DB`, `QUEUE_DB`), so a path is ignored. A query string or fragment stops the boot, and so does any other unusable value |
| `REDIS_CONNECT_TIMEOUT` | no       | `10`    | Connect timeout (1 to 100)                                                                                                                                                                                                        |

## Cache

| Variable         | Required | Default | Description                                           |
| ---------------- | -------- | ------- | ----------------------------------------------------- |
| `CACHE_DB`       | no       | `0`     | Redis database index (0 to 100)                       |
| `CACHE_TTL`      | no       | `10`    | Default TTL in seconds (1 to 604800, which is 7 days) |
| `CACHE_LRU_SIZE` | no       | `5000`  | Maximum items in the in-memory tier                   |

See [Caching](../architecture/caching.md).

## Rate limiting

| Variable                    | Required | Default | Description                                                            |
| --------------------------- | -------- | ------- | ---------------------------------------------------------------------- |
| `RATE_LIMIT_ENABLED`        | no       | `true`  | Master switch                                                          |
| `RATE_LIMIT_TTL`            | no       | `60`    | Window length                                                          |
| `RATE_LIMIT_MAX`            | no       | `100`   | Requests per window, per client IP and route                           |
| `RATE_LIMIT_BLOCK_DURATION` | no       | `60`    | Extra seconds a client stays blocked after exceeding the limit         |
| `RATE_LIMIT_DB`             | no       | `1`     | Redis database index (0 to 100)                                        |
| `RATE_LIMIT_FAIL_OPEN`      | no       | `true`  | When Redis is unreachable: `true` allows requests, `false` answers 500 |

See [Rate limiting](../architecture/rate-limiting.md).

## Authentication

| Variable                      | Required | Default                 | Description                                                                                                                                 |
| ----------------------------- | -------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `JWT_ACCESS_SECRET`           | yes      |                         | At least 32 characters. Must differ from the refresh secret. `change-me` is refused in production and staging                               |
| `JWT_REFRESH_SECRET`          | yes      |                         | Same rules as the access secret                                                                                                             |
| `JWT_ACCESS_TTL`              | no       | `900`                   | Access token lifetime (60 to 86400). Access tokens can't be revoked, so keep this short                                                     |
| `JWT_REFRESH_TTL`             | no       | `2592000` (30 days)     | Refresh token lifetime (3600 to 31536000)                                                                                                   |
| `JWT_ISSUER`                  | no       | `nestjs-boilerplate`    | The `iss` claim, checked on verification                                                                                                    |
| `AUTH_EMAIL_VERIFICATION_TTL` | no       | `86400` (24 hours)      | How long a verification link works (at least 60)                                                                                            |
| `AUTH_PASSWORD_RESET_TTL`     | no       | `3600` (1 hour)         | How long a reset link works (at least 60)                                                                                                   |
| `FRONTEND_URL`                | no       | `http://localhost:3000` | Base URL of the frontend. Email links point at `/verify-email?token=...` and `/reset-password?token=...` here. Trailing slashes are removed |

See [Authentication](../architecture/authentication.md). Generate secrets with `make gen-secrets`.

## Queue

| Variable               | Required | Default | Description                                                          |
| ---------------------- | -------- | ------- | -------------------------------------------------------------------- |
| `QUEUE_DB`             | no       | `2`     | Redis database index (0 to 100)                                      |
| `QUEUE_PREFIX`         | no       | `bull`  | Prefix for every BullMQ key                                          |
| `QUEUE_WORKER_ENABLED` | no       | `true`  | Whether this process consumes jobs. Set `false` on API-only replicas |
| `QUEUE_CONCURRENCY`    | no       | `5`     | Parallel jobs per process (1 to 100)                                 |

See [Queues](../architecture/queues.md).

## Email

| Variable               | Required                    | Default                 | Description                                                                                              |
| ---------------------- | --------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------- |
| `EMAIL_FROM_ADDRESS`   | yes                         |                         | Sender address                                                                                           |
| `EMAIL_FROM_NAME`      | yes                         |                         | Sender name                                                                                              |
| `EMAIL_PROVIDER`       | no                          | `smtp`                  | `smtp` or `sendgrid`                                                                                     |
| `SMTP_URL`             | in production and staging   | `smtp://localhost:1025` | `smtp[s]://[user:password@]host:port`. Mailpit locally. The default is refused in production and staging |
| `SMTP_CONNECT_TIMEOUT` | no                          | `10`                    | Seconds to connect and receive the server greeting (1 to 100)                                            |
| `SMTP_SOCKET_TIMEOUT`  | no                          | `30`                    | Seconds a connected socket may sit idle before the send fails (1 to 600)                                 |
| `SENDGRID_API_KEY`     | when provider is `sendgrid` |                         | Used for SendGrid's SMTP relay                                                                           |

See [Email](../guides/email.md).

## Seed

These are read directly by the seed script, not by a config class.

| Variable              | Required | Default             | Description             |
| --------------------- | -------- | ------------------- | ----------------------- |
| `SEED_ADMIN_EMAIL`    | no       | `admin@example.com` | Admin account to create |
| `SEED_ADMIN_PASSWORD` | yes      |                     | At least 10 characters  |
| `SEED_ADMIN_NAME`     | no       | `Administrator`     | Display name            |

## Observability

OpenTelemetry reads the standard `OTEL_*` variables. The telemetry bootstrap loads the env file before the SDK starts, so values in `.env` are picked up. Variables you leave unset get environment-aware defaults (staging/production: 10 % parent-based sampling, gzip, 30 s metric interval; see [Observability](../operations/observability.md)).

| Variable                                         | Default                                                  | Description                                                                                                     |
| ------------------------------------------------ | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `OTEL_SDK_DISABLED`                              |                                                          | `true` turns the SDK off. CI and the e2e config do this                                                         |
| `OTEL_EXPORTER_OTLP_ENDPOINT`                    | `http://localhost:4318`                                  | Where to push OTLP/HTTP telemetry. In production, your OpenTelemetry Collector                                  |
| `OTEL_SERVICE_NAME`                              | `nestjs-boilerplate`                                     | Service name. Kebab-case, no spaces                                                                             |
| `OTEL_SERVICE_VERSION`                           | `${APP_VERSION}`                                         | Service version                                                                                                 |
| `OTEL_RESOURCE_ATTRIBUTES`                       |                                                          | Extra resource attributes, comma-separated `key=value`, no spaces. `deployment.environment.name` is set for you |
| `OTEL_TRACES_SAMPLER`, `OTEL_TRACES_SAMPLER_ARG` | `parentbased_traceidratio`, `0.1` (deployed)             | Head sampling. Unset in development means everything                                                            |
| `OTEL_TRACES_EXPORTER`, `OTEL_METRICS_EXPORTER`  | `otlp`                                                   | `none` disables that signal's OTLP export                                                                       |
| `OTEL_LOGS_EXPORTER`                             | `otlp` with `APP_LOG_SERVICE=opentelemetry`, else `none` | OTLP log export                                                                                                 |
| `OTEL_NODE_ENABLED_INSTRUMENTATIONS`             | `http,undici,pg,ioredis,redis,runtime-node,host-metrics` | Instrumentation allow-list                                                                                      |
| `OTEL_NODE_RESOURCE_DETECTORS`                   | `env,host,os,serviceinstance`                            | Resource detectors (`process` is off on purpose)                                                                |
| `OTEL_METRIC_EXPORT_INTERVAL`                    | `30000` deployed, `5000` development                     | Metric push interval in ms                                                                                      |
| `OTEL_EXPORTER_OTLP_COMPRESSION`                 | `gzip` (deployed)                                        | OTLP payload compression                                                                                        |
| `OTEL_LOG_LEVEL`                                 | `info`                                                   | Verbosity of the SDK's own diagnostics                                                                          |
| `METRICS_ENABLED`                                | `true`                                                   | Serve the Prometheus scrape endpoint                                                                            |
| `METRICS_HOST`                                   | `0.0.0.0`                                                | Interface of the separate metrics listener. Use `127.0.0.1` unless something else must reach it                 |
| `METRICS_PORT`                                   | `9464`                                                   | Port of the metrics listener                                                                                    |
| `METRICS_PATH`                                   | `/metrics`                                               | Path that serves metrics                                                                                        |
| `METRICS_AUTH_TOKEN`                             |                                                          | Optional bearer token (16+ characters). Prefer a NetworkPolicy and add the token as defence in depth            |

See [Observability](../operations/observability.md).

## Docker Compose variables

These configure `docker-compose.yaml` itself, not the app. All have defaults.

| Variable                               | Default                                          | Used for                                                                                    |
| -------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `DB_USER`, `DB_PASSWORD`, `DB_NAME`    | `postgres`, `postgres`, `nestjs-boilerplate-dev` | Postgres credentials and database; also build `DB_URL` for the `app` and `migrate` services |
| `DB_PORT`, `REDIS_PORT`                | `5432`, `6379`                                   | Published ports                                                                             |
| `REDIS_INSIGHT_PORT`                   | `5540`                                           | RedisInsight                                                                                |
| `MAILPIT_UI_PORT`, `MAILPIT_SMTP_PORT` | `8025`, `1025`                                   | Mailpit                                                                                     |
| `ASPIRE_DASHBOARD_PORT`                | `18888`                                          | Aspire Dashboard UI                                                                         |
| `APP_PREFIX`, `APP_PORT`               | `nestjs-boilerplate`, `3000`                     | Compose project name, container names, image name and the published app port                |

`JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` are **required** by Compose for every command. See [Docker](../operations/docker.md).
