# Observability

Logging, request correlation, tracing, metrics and health checks. All of it is wired in before the app handles its first request.

## Logging

`src/core/observability/logger/logger.module.ts` configures `nestjs-pino`.

- **Destination.** `APP_LOG_SERVICE=console` (the default) pretty-prints through `pino-pretty`. `opentelemetry` sends structured records over OTLP and prints nothing to the console.
- **Correlation.** Every log line in a request's lifecycle carries that request's ID. See [Request context](#request-context).
- **Level by status.** HTTP request logs are `error` for 5xx, `warn` for 4xx and `info` otherwise.
- **Redaction.** `loggingRedactPaths` redacts these values from request logs: the `authorization`, `proxy-authorization` and `x-api-key` headers, and `req.body.token`, `refreshToken`, `accessToken`, `email`, `password`, `oldPassword` and `newPassword`. They appear as `[Redacted]`. This covers **inbound request logging only**. It doesn't touch values you log yourself, so follow the example of `EmailService.send()`, which deliberately doesn't log the recipient.
- **Allow-listed request fields.** The `req` serializer copies only the ID, method, URL, query, params, and the `host`, `user-agent` and `x-request-id` headers. `Authorization` and `Cookie` are never copied. With `APP_DEBUG=true` the body is added, with the redaction above applied.
- **Probe routes are excluded** from automatic request logging, so probe traffic doesn't flood the logs.
- **Errors keep their stack.** `GlobalExceptionFilter` logs every 5xx with the stack and `requestId`. The response body carries the same `requestId`. The logger has no custom `err` serializer on purpose: Pino passes it an already-serialised object, and a custom one would destroy the stack. See the comment in `logger.module.ts`.
- **Database query logging** prints errors, warnings and migrations only, never queries. TypeORM would print bound parameters, which include password and token hashes.

To get a logger in your own code, inject `Logger` from `@nestjs/common`. The module provides a transient instance named after the injecting class, so you don't write `new Logger("YourService")`:

```ts
constructor(private readonly logger: Logger) {}

this.logger.error("something failed", stack);
```

### Request context

`src/core/http-context/` (`HttpContextModule.forRoot()`, global) uses `nestjs-cls` to give every request an ID and exposes it through the injectable `HttpContext` class, so you don't pass it through every function signature.

The ID is the incoming `x-request-id` header only if it is a valid UUID. Otherwise it is a generated UUIDv7. Anything else a client sends is ignored, so nobody can forge log lines with arbitrary IDs.

```ts
constructor(private readonly ctx: HttpContext) {}

this.ctx.getRequestId();
```

`AppService.getOk()` shows the pattern. The same ID appears on every log line of the request and in the `requestId` field of every [error response](../architecture/error-handling.md). A client-reported error can therefore be traced straight to its server-side logs.

## Tracing and metrics

`src/core/observability/opentelemetry.ts` configures a `NodeSDK` with OTLP export of traces and metrics, and `getNodeAutoInstrumentations()`. That instruments Express, `pg`, the Redis clients and more without manual calls.

Metrics are **pushed** over OTLP. There is **no `/metrics` endpoint** to scrape.

```mermaid
flowchart LR
    app["App process<br/>OpenTelemetry SDK"]
    app -- "local: OTLP/HTTP :4318" --> aspire["Aspire Dashboard<br/>traces, logs, metrics"]
    app -- "production: OTLP/HTTP" --> col[OpenTelemetry Collector]
    col --> tempo[Tempo<br/>traces]
    col --> loki[Loki<br/>logs]
    col --> prom[Prometheus or Mimir<br/>metrics]
    tempo --> graf[Grafana]
    loki --> graf
    prom --> graf
```

The app only speaks OTLP, so local and production differ by environment variables alone.

### Load order matters

`main.ts` imports `opentelemetry.ts` first. That file's own first import (`load-env.side-effect.ts`) loads the env file so the `OTEL_*` variables are visible, and `startTelemetry()` runs before `NestFactory.create()`. Auto-instrumentation has to patch modules before they are used, so don't reorder these imports.

### Tuning

- Batch export settings are larger in production (bigger queues and batches, longer intervals) and small and fast in development, so spans show up quickly.
- `fs` and `dns` instrumentation are disabled: high volume, low value.
- The HTTP instrumentation ignores `/health`, `/livez`, `/readyz`, `/metrics` and `/favicon.ico`, so probes don't clutter traces.

### Shutdown

The file registers no signal handlers and never calls `process.exit()`, which would kill in-flight requests before Nest finished them. Instead, `GracefulShutdownModule.forRoot({ cleanup })` in `CoreModule` calls `shutdownTelemetry()` after in-flight requests drain. It flushes spans and metrics with a 10 second hard timeout.

### Turning it off

Set `OTEL_SDK_DISABLED=true`. CI and the e2e config do. See [Environment variables](../reference/environment-variables.md#observability).

### Custom spans and metrics

Use `trace.getTracer()` and `metrics.getMeter()` from `@opentelemetry/api` where auto-instrumentation isn't enough, for example a span around business logic. The SDK is already initialised by the time your code runs.

## Local stack

The `aspire-dashboard` service in `docker-compose.yaml` runs the standalone [Aspire Dashboard](https://aspire.dev/dashboard/standalone/), an OTLP receiver with a UI for traces, logs and metrics.

| Port      | Container | Host (`127.0.0.1`)                |
| --------- | --------- | --------------------------------- |
| UI        | `18888`   | `18888` (`ASPIRE_DASHBOARD_PORT`) |
| OTLP/gRPC | `18889`   | `4317`                            |
| OTLP/HTTP | `18890`   | `4318` (used by the app)          |

- App on your host: the OTLP default, `http://localhost:4318`, already points at it. Open <http://localhost:18888>.
- App in Compose: `.env.docker` sets `http://aspire-dashboard:18890`. Inside the Compose network the container port applies, not the published one.
- Logs show up only with `APP_LOG_SERVICE=opentelemetry` (see [Logging](#logging)).

The dashboard runs without a login and its OTLP endpoints accept any sender. Every port is bound to `127.0.0.1` and `AllowedHosts` rejects other `Host` headers, so don't publish them on another interface. To require a login, remove `ASPIRE_DASHBOARD_UNSECURED_ALLOW_ANONYMOUS` and take the token URL from `docker compose logs aspire-dashboard`.

Telemetry is held in memory, capped at the dashboard's defaults (100,000 logs and 100,000 traces). With `run` persistence it is also written, unencrypted, to the `aspire-dashboard-data` volume, so earlier runs (up to 10 per application) survive a restart. `make docker-reset FORCE=1` deletes it.

Coming from the previous Grafana container: `GRAFANA_PORT`, `GRAFANA_USERNAME`, `GRAFANA_PASSWORD` and `PROMETHEUS_RETENTION_PERIOD` no longer do anything. Run `docker compose down --remove-orphans` to remove the old container, and delete its data volume by hand (`docker volume ls`). `make docker-reset` only removes volumes the compose file still declares.

Compose also runs RedisInsight at <http://localhost:5540> (add a database with host `valkey`, port `6379`) to browse cache, rate-limit and queue keys, and Mailpit at <http://localhost:8025> for outgoing email. Neither Valkey nor Mailpit exposes Prometheus metrics here, and nothing scrapes them.

## Production

Send telemetry to an OpenTelemetry Collector that forwards to your Grafana stack: Tempo for traces, Loki for logs, Prometheus or Mimir for metrics. This repository doesn't provision the Collector or the backends (see [Deployment](deployment.md)). The Aspire Dashboard isn't meant for production: it keeps data in memory and its OTLP endpoints are open by default.

Set these on the API and worker deployments:

| Variable                                         | Example                           | Notes                                                                                                                          |
| ------------------------------------------------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `OTEL_EXPORTER_OTLP_ENDPOINT`                    | `http://otel-collector:4318`      | The Collector's OTLP/HTTP base URL. The SDK appends `/v1/traces`, `/v1/metrics` and `/v1/logs`                                 |
| `OTEL_EXPORTER_OTLP_HEADERS`                     | `Authorization=Bearer <token>`    | Only if the receiver needs auth. Applies to traces, metrics and logs                                                           |
| `OTEL_TRACES_SAMPLER`, `OTEL_TRACES_SAMPLER_ARG` | `parentbased_traceidratio`, `0.1` | Head sampling. Unset, every trace is recorded                                                                                  |
| `OTEL_SERVICE_NAME`, `OTEL_RESOURCE_ATTRIBUTES`  |                                   | Identify the service and environment in your backend. Use distinct names if the API and the worker run as separate deployments |
| `APP_LOG_SERVICE`                                | `opentelemetry`                   | Sends logs to the Collector. `console` prints `pino-pretty` text, not JSON                                                     |

- Traces and metrics go out over HTTP/protobuf (the `-proto` exporter packages), and the log transport defaults to the same. Use the Collector's `4318` receiver, not `4317`.
- Don't set `OTEL_EXPORTER_OTLP_PROTOCOL=grpc`. It moves only the log transport to gRPC.
- `shutdownTelemetry()` flushes with a 10 second cap (see [Shutdown](#shutdown)). Keep the termination grace period longer than that plus the 5 second request drain.
- Metrics are pushed. If Prometheus expects to scrape, enable its OTLP receiver or have the Collector expose a Prometheus exporter.

## Health checks

Three endpoints, served at the **server root, outside `/api`**. They are public and never rate limited.

| Endpoint  | Checks                                              | Use for                        |
| --------- | --------------------------------------------------- | ------------------------------ |
| `/health` | Postgres, Redis (rate limiter), memory heap and RSS | diagnostics and dashboards     |
| `/readyz` | Postgres only                                       | Kubernetes **readiness** probe |
| `/livez`  | nothing. Returns a static `{ "status": "ok" }`      | Kubernetes **liveness** probe  |

A failing dependency makes `/health` return 503, and `/readyz` too when it is Postgres. The body is a Problem Details document listing the per-indicator `checks`. `/livez` stays 200, so a database outage doesn't restart pods. With Redis down, `/livez` and `/readyz` stay 200 and only `/health` is 503.

The memory checks in `/health` fail when heap use passes 70 % of V8's heap limit or RSS passes 80 %.

Why they are split: a database outage should take an instance out of rotation (readiness), and a restart wouldn't fix it (liveness). See [ADR 4](../adr/0004-separate-liveness-and-readiness-probes.md). For probe configuration, see [Deployment](deployment.md#health-probes).
