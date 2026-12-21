# Observability

Logging, request correlation, tracing, metrics and health checks. All of it is wired in before the app handles its first request.

## Logging

`src/core/observability/logger/logger.module.ts` configures `nestjs-pino`.

- **Destination.** `APP_LOG_SERVICE` picks the format:
  - `console` pretty-prints through `pino-pretty`. For local development only: it is slow and unparseable. The app warns on stderr if you use it in staging or production.
  - `json` writes one JSON object per line to stdout through an asynchronous destination. Use this in production with a log shipper (Collector `filelog`, Promtail, a cloud agent).
  - `opentelemetry` does the same as `json` **and** ships each record once over OTLP (through the pino instrumentation). Logs still go to stdout, so `kubectl logs` keeps working.
  - Records are only sent over OTLP with `opentelemetry`. In the other modes `OTEL_LOGS_EXPORTER` defaults to `none`.
- **Correlation fields on every line.** `request_id` (pino-http), `correlation_id`, `trace_id`, `span_id`, `trace_flags` and, inside queue workers, `job_id`. `trace_id`/`span_id` use the field names the Collector and Grafana (Loki derived fields) recognise, so a log line links to its trace. See [Request context](#request-context-and-ids).
- **Level by status.** HTTP request logs are `error` for 5xx, `warn` for 4xx and `info` otherwise. Levels are strings (`"level":"info"`), not pino's numeric codes.
- **Redaction.** `loggingRedactPaths` redacts these values from request logs: the `authorization`, `proxy-authorization`, `x-api-key`, `cookie` and `set-cookie` headers, and `req.body.token`, `refreshToken`, `accessToken`, `email`, `password`, `oldPassword` and `newPassword`. They appear as `[Redacted]`. This covers **inbound request logging only**. It doesn't touch values you log yourself, so follow the example of `EmailService.send()`, which deliberately doesn't log the recipient.
- **URLs are sanitised.** The URL and query in access logs, the 5xx log line and the span's `url.query` mask sensitive query parameters (`token`, `access_token`, `refresh_token`, `code`, `password`, `api_key`, `signature` and similar, listed in `SENSITIVE_QUERY_PARAMS`) with `[Redacted]` / `REDACTED`. Previously one-time tokens in `?token=` ended up in logs and traces.
- **Allow-listed request fields.** The `req` serializer copies only the ID, method, URL, query, params, and the `host`, `user-agent` and `x-request-id` headers. `Authorization` and `Cookie` are never copied. With `APP_DEBUG=true` the body is added, with the redaction above applied. Never enable `APP_DEBUG` outside development.
- **Probe routes are excluded** from automatic request logging, so probe traffic doesn't flood the logs.
- **Errors keep their stack.** `GlobalExceptionFilter` logs every 5xx with the stack and the ids, and records the exception on the active span. The logger has no custom `err` serializer on purpose: Pino passes it an already-serialised object, and a custom one would destroy the stack.
- **Database query logging** prints errors, warnings and migrations only, never queries. TypeORM would print bound parameters, which include password and token hashes.

To get a logger in your own code, inject `Logger` from `@nestjs/common`. The module provides a transient instance named after the injecting class, so you don't write `new Logger("YourService")`:

```ts
constructor(private readonly logger: Logger) {}

this.logger.error("something failed", stack);
```

### Request context and IDs

`src/core/http-context/` (`HttpContextModule.forRoot()`, global) uses `nestjs-cls` to give every request its IDs, and exposes them through the injectable `HttpContext` class so you don't pass them through function signatures.

| ID             | Header (in and out) | Scope                                        | Source                                                     |
| -------------- | ------------------- | -------------------------------------------- | ---------------------------------------------------------- |
| request id     | `x-request-id`      | one HTTP request on this service             | inbound value if valid, else a generated UUIDv7            |
| correlation id | `x-correlation-id`  | a business flow across services and **jobs** | inbound value if valid, else the request id                |
| trace id       | `x-trace-id` (out)  | one distributed trace                        | W3C `traceparent` (in and out through the OTel propagator) |
| span id        | n/a                 | one operation                                | the active span (logs only)                                |
| job id         | n/a                 | one BullMQ job                               | `queue:jobId` (logs only)                                  |

- An inbound id is accepted only if it matches `^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$`. Anything else (spaces, markup, control characters, too long or short) is **replaced**, never reflected, so nobody can forge or inject log lines.
- `traceparent`/`tracestate`/`baggage` are propagated by the W3C propagators. `x-correlation-id` is carried by a custom propagator (`CorrelationIdPropagator`) on outgoing HTTP calls instrumented by OTel and into BullMQ jobs, where the worker restores it (`runInJobContext`).
- The request id is deliberately **not** propagated downstream: each hop has its own. Use the correlation id to join hops and the trace id to see the call tree.
- Responses carry `x-request-id`, `x-correlation-id` and `x-trace-id`, and CORS exposes them (`Access-Control-Expose-Headers`) so browser clients can report them. Error bodies (Problem Details) contain `requestId`, `correlationId` and `traceId`.
- Each server span gets `app.request.id`, `app.correlation.id` and, on authenticated routes, `enduser.id` / `enduser.role`.

```ts
constructor(private readonly ctx: HttpContext) {}

this.ctx.getRequestId();
this.ctx.getCorrelationId();
this.ctx.getTraceId();
```

## Tracing

`src/core/observability/opentelemetry.ts` configures a `NodeSDK` with OTLP export of traces and metrics. `src/core/observability/telemetry-config.ts` holds the environment-aware defaults, instrumentation settings and filters.

```mermaid
flowchart LR
    app["App process<br/>OpenTelemetry SDK"]
    app -- "local: OTLP/HTTP :4318" --> aspire["Aspire Dashboard<br/>traces, logs, metrics"]
    app -- "production: OTLP/HTTP" --> col[OpenTelemetry Collector]
    prom0["Prometheus"] -- "scrape :9464/metrics" --> app
    col --> tempo[Tempo<br/>traces]
    col --> loki[Loki<br/>logs]
    col --> prom[Prometheus or Mimir<br/>metrics]
    tempo --> graf[Grafana]
    loki --> graf
    prom --> graf
```

### Load order matters

`main.ts` imports `opentelemetry.ts` first. That file's own first import (`load-env.side-effect.ts`) loads the env file so the `OTEL_*` variables are visible, and `startTelemetry()` runs before `NestFactory.create()`. Don't reorder these imports. No ESM loader hook is needed: the instrumented libraries (`http`, `pg`, `ioredis`, `redis`) are loaded as CommonJS, and tests confirm they are patched.

### What is traced

An **allow-list** of instrumentations is enabled (`OTEL_NODE_ENABLED_INSTRUMENTATIONS`): `http`, `undici`, `pg`, `ioredis`, `redis`, `runtime-node`, `host-metrics` (+ `pino` for OTLP logs). The auto-instrumentation bundle's default "everything" produced roughly twice the spans (Express router middleware spans, `net.connect`, pool connects) for little value. Override the variable to widen it.

- **Server spans are named `METHOD /route/:template`** and carry `http.route`. Express 5 doesn't expose the route in time for the OTel HTTP instrumentation, so `TraceContextMiddleware` sets it when the response finishes. Unmatched requests get a single bounded value, so path scans can't blow up metric cardinality.
- **Probes (`/health`, `/livez`, `/readyz`, `/metrics`, `/favicon.ico`) and CORS preflights are not traced.**
- **Redis statements record only the command name.** The default serializer put full BullMQ job payloads (recipient addresses, one-time-token links) into `db.query.text`.
- **PostgreSQL / Redis spans need a parent** (`requireParentSpan`), and connection spans are skipped, so background connection chatter doesn't create root traces.
- **BullMQ housekeeping** root spans (lock extension, stalled-job checks) are dropped by `NoiseFilteringSpanProcessor`. Job spans (`add email.send` → `process email` → `complete email`) join the request's trace through the propagated context.
- **Not instrumented:** `@opentelemetry/instrumentation-nestjs-core` supports Nest `<12` only, so there are no controller/guard/pipe spans. Add them where you need them with `@Traced()` or `TracingService` (below). Re-check when that package adds Nest 12 support.
- Attribute values are capped at 4096 characters.

### Sampling

In staging and production the default is `parentbased_traceidratio` at **10 %**: a remote parent's decision is honoured, and new traces are sampled one in ten. This is head sampling, so 90 % of error traces are dropped too. If you need every error trace, keep the app at a higher ratio and do **tail sampling in the Collector** (`tail_sampling` processor: keep errors and slow traces, sample the rest). Set `OTEL_TRACES_SAMPLER` / `OTEL_TRACES_SAMPLER_ARG` to change it. In development everything is recorded.

### Custom spans

```ts
import { Traced } from "~/core/observability/tracing/traced.decorator.js";

class InvoiceService {
  @Traced() // span "InvoiceService.generate"; errors are recorded and rethrown
  async generate(id: string) {}
}

// or imperatively
await this.tracing.withSpan("invoice.render", () => render(), {
  attributes: { "invoice.id": id },
});
this.tracing.setAttributes({ "invoice.lines": lines.length });
```

`TracingService` and `MetricsService` are provided globally. Without an SDK (`OTEL_SDK_DISABLED=true`) they become no-ops.

### Shutdown

The file registers no signal handlers and never calls `process.exit()`, which would kill in-flight requests before Nest finished them. Instead, `GracefulShutdownModule.forRoot({ cleanup })` in `CoreModule` calls `shutdownTelemetry()` after in-flight requests drain. It flushes spans and metrics with a 10 second hard timeout.

### Turning it off

Set `OTEL_SDK_DISABLED=true`. CI and the e2e config do. See [Environment variables](../reference/environment-variables.md#observability).

## Metrics

Metrics are exported **two ways**, and you can use either or both:

1. **Pushed over OTLP** every 30 s in staging/production (5 s in development). Turn off with `OTEL_METRICS_EXPORTER=none`.
2. **Scraped by Prometheus** from a separate listener: `http://<pod>:9464/metrics` (`METRICS_HOST`, `METRICS_PORT`, `METRICS_PATH`). It is **not** on the public API port, so ingress can't expose it by accident. Disable it with `METRICS_ENABLED=false`.

Securing the scrape endpoint:

- Prefer network controls: a Kubernetes `NetworkPolicy` that only allows your Prometheus into port 9464, no Service/Ingress for it, or `METRICS_HOST=127.0.0.1` with a sidecar.
- Optionally set `METRICS_AUTH_TOKEN` (16+ characters); requests then need `Authorization: Bearer <token>` (constant-time comparison). The app warns at boot if the listener is non-loopback without a token.
- Only `GET`/`HEAD` on the configured path answer; everything else is 404/405.

```yaml
# Prometheus scrape config
scrape_configs:
  - job_name: nestjs-api
    metrics_path: /metrics
    authorization:
      credentials_file: /etc/prometheus/secrets/metrics-token # if METRICS_AUTH_TOKEN is set
    kubernetes_sd_configs: [ { role: pod } ]
```

What you get:

| Metric                                     | Source                          | Notes                                           |
| ------------------------------------------ | ------------------------------- | ----------------------------------------------- |
| `http.server.request.duration` (histogram) | HTTP instrumentation            | labelled with `http.route`, method, status      |
| `http.server.active_requests`              | `ActiveRequestsMiddleware`      | up-down counter by method                       |
| `bullmq.*` (jobs, durations, waits)        | `bullmq-otel` (`enableMetrics`) | per queue                                       |
| `nodejs.eventloop.*`, GC, heap             | `runtime-node`                  | event-loop delay is the first thing to alert on |
| `process.cpu.*`, `process.memory.*`        | `host-metrics`                  | process groups only                             |
| `db.client.*` / Redis client               | `pg`, `ioredis`, `redis`        | operation duration                              |

**Naming caveat.** The Prometheus exporter in the JS SDK emits the OpenTelemetry names with dots turned into underscores and **without unit suffixes** (`http_server_request_duration`, not `http_server_request_duration_seconds`). Prometheus' native OTLP receiver and the Collector's `prometheusremotewrite`/`prometheus` exporter add the suffixes. If you scrape _and_ push to the same Prometheus you will get two differently named series, so pick one path per environment (recommended: OTLP via the Collector in production, scrape locally and in simple deployments) and write dashboards against that.

Add your own with `MetricsService` (instruments are cached by name):

```ts
constructor(private readonly metrics: MetricsService) {}

this.metrics
  .counter("orders.created", { description: "Orders placed" })
  .add(1, { channel: "web" });
```

Keep label values low-cardinality (never user ids, emails or raw paths).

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
- The Prometheus scrape endpoint is published on `127.0.0.1:9464` by the `app` service (`METRICS_PORT`).

The dashboard runs without a login and its OTLP endpoints accept any sender. Every port is bound to `127.0.0.1` and `AllowedHosts` rejects other `Host` headers, so don't publish them on another interface. To require a login, remove `ASPIRE_DASHBOARD_UNSECURED_ALLOW_ANONYMOUS` and take the token URL from `docker compose logs aspire-dashboard`.

Telemetry is held in memory, capped at the dashboard's defaults (100,000 logs and 100,000 traces). With `run` persistence it is also written, unencrypted, to the `aspire-dashboard-data` volume, so earlier runs (up to 10 per application) survive a restart. `make docker-reset FORCE=1` deletes it.

Coming from the previous Grafana container: `GRAFANA_PORT`, `GRAFANA_USERNAME`, `GRAFANA_PASSWORD` and `PROMETHEUS_RETENTION_PERIOD` no longer do anything. Run `docker compose down --remove-orphans` to remove the old container, and delete its data volume by hand (`docker volume ls`). `make docker-reset` only removes volumes the compose file still declares.

Compose also runs RedisInsight at <http://localhost:5540> (add a database with host `valkey`, port `6379`) to browse cache, rate-limit and queue keys, and Mailpit at <http://localhost:8025> for outgoing email. Neither Valkey nor Mailpit exposes Prometheus metrics here, and nothing scrapes them.

## Production

Send telemetry to an OpenTelemetry Collector that forwards to your Grafana stack: Tempo for traces, Loki for logs, Prometheus or Mimir for metrics. This repository doesn't provision the Collector or the backends (see [Deployment](deployment.md)). The Aspire Dashboard isn't meant for production: it keeps data in memory and its OTLP endpoints are open by default.

Set these on the API and worker deployments:

| Variable                                         | Example                           | Notes                                                                                                                          |
| ------------------------------------------------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `OTEL_EXPORTER_OTLP_ENDPOINT`                    | `http://otel-collector:4318`      | The Collector's OTLP/HTTP base URL. The SDK appends `/v1/traces`, `/v1/metrics` and `/v1/logs`. The app warns at boot if unset |
| `OTEL_EXPORTER_OTLP_HEADERS`                     | `Authorization=Bearer <token>`    | Only if the receiver needs auth. Applies to traces, metrics and logs                                                           |
| `OTEL_TRACES_SAMPLER`, `OTEL_TRACES_SAMPLER_ARG` | `parentbased_traceidratio`, `0.1` | Defaults to this in staging/production. See [Sampling](#sampling)                                                              |
| `OTEL_SERVICE_NAME`, `OTEL_RESOURCE_ATTRIBUTES`  | `nestjs-api`                      | Use distinct service names if the API and the worker run as separate deployments. No spaces in `OTEL_RESOURCE_ATTRIBUTES`      |
| `APP_LOG_SERVICE`                                | `json` or `opentelemetry`         | `json`: stdout only, collected by an agent. `opentelemetry`: stdout plus OTLP. Never `console` in production                   |
| `METRICS_*`                                      | see [Metrics](#metrics)           | Scrape listener, token and port                                                                                                |

- Traces and metrics go out over HTTP/protobuf (the `-proto` exporter packages) with gzip. Use the Collector's `4318` receiver, not `4317`.
- Don't set `OTEL_EXPORTER_OTLP_PROTOCOL=grpc`: the installed exporters are HTTP-only.
- The default resource detectors are `env,host,os,serviceinstance`. The `process` detector is off because it records the full command line (and so any secrets passed as arguments), the OS user and file paths. Add pod/namespace labels with `OTEL_RESOURCE_ATTRIBUTES` or the Collector's `k8sattributes` processor.
- `shutdownTelemetry()` flushes with a 10 second cap (see [Shutdown](#shutdown)). Keep the termination grace period longer than that plus the 5 second request drain.
- Span batching uses the OpenTelemetry defaults (tune with the standard `OTEL_BSP_*` variables); only development flushes every second so spans show up quickly. The previous hand-tuned production values were smaller than the SDK defaults, which dropped spans under load.

Collector pipeline sketch (tail sampling for errors and slow traces, redaction as defence in depth):

```yaml
processors:
  memory_limiter:
    { check_interval: 1s, limit_percentage: 80, spike_limit_percentage: 20 }
  tail_sampling:
    decision_wait: 10s
    policies:
      - {
          name: errors,
          type: status_code,
          status_code: { status_codes: [ ERROR ] },
        }
      - { name: slow, type: latency, latency: { threshold_ms: 1000 } }
      - {
          name: baseline,
          type: probabilistic,
          probabilistic: { sampling_percentage: 10 },
        }
  attributes/scrub:
    actions:
      - { key: url.query, action: delete }
```

If you use tail sampling, set the app to `OTEL_TRACES_SAMPLER=parentbased_always_on` so the Collector sees every trace.

## Health checks

Three endpoints, served at the **server root, outside `/api`**. They are public and never rate limited.

| Endpoint  | Checks                                                | Use for                        |
| --------- | ----------------------------------------------------- | ------------------------------ |
| `/health` | Postgres, Redis, the email queue, memory heap and RSS | diagnostics and dashboards     |
| `/readyz` | Postgres only                                         | Kubernetes **readiness** probe |
| `/livez`  | nothing. Returns a static `{ "status": "ok" }`        | Kubernetes **liveness** probe  |

A failing dependency makes `/health` return 503, and `/readyz` too when it is Postgres. The body is a Problem Details document listing the per-indicator `checks`. `/livez` stays 200, so a database outage doesn't restart pods. With Redis down, `/livez` and `/readyz` stay 200 and only `/health` is 503.

The Redis check (`redis-ratelimit`) pings the rate limiter's connection. Every Redis connection in the app is built from the same `REDIS_URL`, so it also shows whether the server is reachable for the cache and the queue. `queue-email` goes over BullMQ's own connection, which can fail separately, and reports the job counts: `waiting`, `active`, `delayed` and `failed`. The counts are informational: only an unreachable queue marks it down, never a large backlog. A growing `failed` or `waiting` is how a stopped worker or a broken mail server shows up.

The memory checks in `/health` fail when heap use passes 70 % of V8's heap limit or RSS passes 80 %.

Why they are split: a database outage should take an instance out of rotation (readiness), and a restart wouldn't fix it (liveness). See [ADR 4](../adr/0004-separate-liveness-and-readiness-probes.md). For probe configuration, see [Deployment](deployment.md#health-probes).
