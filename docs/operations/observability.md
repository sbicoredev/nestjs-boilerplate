# Observability

Logging, request correlation, tracing, metrics and health checks. All of it is wired in before the app handles its first request.

## Logging

`src/core/observability/logger/logger.module.ts` configures `nestjs-pino`.

- **Format.** Structured JSON by default. With `APP_LOG_SERVICE=console` (the local default) it is pretty-printed through `pino-pretty`. With `APP_LOG_SERVICE=opentelemetry`, logs are also shipped over OTLP.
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
    app["App process<br/>OpenTelemetry SDK"] -- "OTLP :4318 (HTTP)" --> lgtm
    subgraph lgtm [grafana/otel-lgtm]
        tempo[Tempo<br/>traces]
        loki[Loki<br/>logs]
        prom[Prometheus<br/>metrics]
        graf[Grafana]
    end
    tempo --> graf
    loki --> graf
    prom --> graf
```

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

The `otel-lgtm` service in `docker-compose.yaml` bundles Grafana, Loki (logs), Tempo (traces) and Prometheus (metrics) behind one OTLP receiver on `4317` (gRPC) and `4318` (HTTP).

To use it, set `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318` (uncomment it in `.env`) and open Grafana at <http://localhost:3001> (`GRAFANA_PORT`). Anonymous admin access is on for local convenience only.

Compose also runs RedisInsight at <http://localhost:5540> (add a database with host `valkey`, port `6379`) to browse cache, rate-limit and queue keys, and Mailpit at <http://localhost:8025> for outgoing email. Neither Valkey nor Mailpit exposes Prometheus metrics here, and nothing scrapes them.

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
