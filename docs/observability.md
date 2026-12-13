# Observability

Three pillars, all wired in before the app even starts handling requests.

## Logging (Pino)

`core/observability/logger/logger.module.ts` configures `nestjs-pino`:

- **Structured JSON** in general; pretty-printed via `pino-pretty` when
  `APP_LOG_SERVICE=console` (the local-dev default).
- **Request correlation**: every log line within a request's lifecycle
  carries that request's ID (see [Request context](#request-context) below).
- **Status-derived log level** for HTTP request logs: 5xx → `error`, 4xx →
  `warn`, else `info` (`customLogLevel` in `LoggerModule`).
- **Automatic secret redaction** — `loggingRedactPaths` in
  `logger.module.ts` masks (censors as `**GDPR COMPLIANT**`):
  `authorization`/`proxy-authorization`/`x-api-key` headers, and
  `req.body.{token,refreshToken,accessToken,email,password,oldPassword,newPassword}`.
  **This list only covers inbound request logging** — it does not redact
  values you log yourself elsewhere in application code. See
  `EmailService.send()` for an example of deliberately _not_ logging a
  recipient address for exactly this reason; follow that pattern for any
  other PII you'd otherwise be tempted to log directly.
- Health check routes (`/health{z}`, `/ready{z}`, `/live{z}`) are excluded
  from automatic HTTP request logging (`exclude` in the Pino config) to
  avoid flooding logs with probe traffic, so probes carry no request id either.
- **Errors keep their stack.** `GlobalExceptionFilter` logs every 5xx with the stack and
  `requestId`; the response body carries the same `requestId`. The logger deliberately
  has no custom `err` serializer (it would receive an already serialised object and
  destroy the stack, see `logger.module.ts`). Verified live: a forced 500 logs
  `GET /api/todos failed with 500 (requestId=...)` followed by the stack.
- `req` logging is an allow-list (id, method, url, query, params, host, user-agent,
  `x-request-id`): headers such as `Authorization` and `Cookie` are never copied.
- Database query logging prints errors, warnings and migrations only, never queries:
  TypeORM would print bound parameters, which include password and token hashes.

Getting a logger in your own code: inject `Logger` from `@nestjs/common`
(NestJS's own, not Pino's directly) — `loggerProvider` in this module
provides a `TRANSIENT`-scoped instance pre-named after the injecting
class via `INQUIRER`, so `new Logger("YourService")` boilerplate isn't
needed:

```ts
constructor(private readonly logger: Logger) {}
this.logger.error("something failed", stack);
```

### Request context

`core/http-context/` (`HttpContextModule.forRoot()`, global) uses
`nestjs-cls` to give every request an ID — taken from the incoming
`x-request-id` header **only if it is a valid UUID**, otherwise generated (`<uuidv7>`;
anything else a client sends is ignored, so log lines cannot be forged with arbitrary
ids) —
and makes it available anywhere via DI (`HTTP_CONTEXT` token /
`HttpContext` interface), without threading it through every function
signature by hand:

```ts
constructor(@Inject(HTTP_CONTEXT) private readonly ctx: HttpContext) {}
this.ctx.getRequestId();
```

`AppService.getOk()` shows this pattern. The same request ID shows up in
every log line for that request, and in the `requestId` field of every
`ProblemDetails` error response (see [Error Handling](./error-handling.md))
— so a client-reported error can be grep'd straight to its full
server-side log trail.

## Tracing & metrics (OpenTelemetry)

`core/observability/opentelemetry.ts` configures a `NodeSDK` with OTLP export (traces and
metrics, **push** model) and `getNodeAutoInstrumentations()`, which instruments Express,
`pg`, Redis clients and so on without manual calls. There is **no `/metrics` scrape
endpoint**: metrics leave the process only through OTLP.

**It is loaded before Nest.** `main.ts` imports `opentelemetry.ts` first; that file's own
first import (`load-env.side-effect.ts`) loads the env file so the `OTEL_*` variables are
visible, and `startTelemetry()` runs before `NestFactory.create()`. Auto-instrumentation
must patch modules before they are used, so do not reorder these imports.

Notable tuning:

- Batch export settings scale up in production (bigger queues and batches, longer
  intervals) versus development (small and fast, so spans show up quickly).
- `fs` and `dns` instrumentation are disabled: high volume, low signal.
- The HTTP instrumentation ignores `/health`, `/livez`, `/readyz`, `/metrics` and
  `/favicon.ico`, so probe traffic does not pollute traces.
- **Shutdown.** The file registers no signal handlers and never calls `process.exit()`
  (that would kill in-flight requests before Nest finished them). Instead
  `GracefulShutdownModule.forRoot({ cleanup })` in `CoreModule` calls
  `shutdownTelemetry()` after in-flight requests have drained, flushing spans and metrics
  with a 10 s hard timeout.

Set `OTEL_SDK_DISABLED=true` to disable the SDK (CI and the e2e config do).
`APP_LOG_SERVICE=opentelemetry` additionally ships logs over OTLP.

### Local observability stack

The `otel-lgtm` service in `docker-compose.yaml` (`grafana/otel-lgtm`) bundles Grafana,
Loki (logs), Tempo (traces) and Prometheus (metrics) behind one OTLP receiver on `4317`
(gRPC) and `4318` (HTTP). Point the app at it with
`OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318` (uncomment it in `.env`); Grafana is on
`http://localhost:3001` (`GRAFANA_PORT`). Anonymous admin access is enabled for local
convenience only.

The compose file also runs **RedisInsight** (`http://localhost:5540`; add a database with
host `valkey`, port `6379`) to browse the cache, rate-limit and queue keys, and **Mailpit**
(`http://localhost:8025`) for outgoing email. Valkey and Mailpit are plain containers:
neither is configured to expose Prometheus metrics, and nothing scrapes them.

## Adding your own spans/metrics

Use `@opentelemetry/api`'s `trace.getTracer()` / `metrics.getMeter()`
directly in application code where auto-instrumentation isn't enough
(e.g. a custom business-logic span) — the SDK is already initialized
globally by the time any of your code runs.
