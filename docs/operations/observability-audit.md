# Observability audit

Audit of the observability setup as received, and what changed. Every finding marked **verified** was reproduced by running the unchanged app against a local OTLP receiver, Postgres and Redis, and re-checked after the fix. Decision record: [ADR 3](../adr/0003-opentelemetry-first-observability-contract.md). How it works now: [Observability](observability.md).

## Security

| #   | Finding                                                                                                                                                                                       | Severity | Fix                                                                                         |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------- |
| S1  | `?token=…` leaked in the access-log message, `url` and `query`, in the 5xx log line and in the span's `url.query` (**verified**)                                                              | High     | Query sanitiser on logs and spans; `redactedQueryParams*` on the HTTP instrumentation       |
| S2  | The default ioredis instrumentation put the full BullMQ job payload (recipient email, template context including one-time-token links) into `db.query.text` of `evalsha` spans (**verified**) | High     | Statement serializer records the command name only                                          |
| S3  | `process` resource detector would attach the command line (secrets passed as arguments), OS user and paths to every signal                                                                    | Medium   | Detectors limited to `env,host,os,serviceinstance`                                          |
| S4  | A correlation id taken from clients needs the same protection against log injection as the request id (the old check accepted UUIDs only, so there was no precedent for other formats)        | Medium   | Strict regex for inbound ids; anything else replaced, never reflected                       |
| S5  | `cookie` / `set-cookie` not in the redaction list                                                                                                                                             | Medium   | Added to `loggingRedactPaths`                                                               |
| S6  | No metrics endpoint existed; a naive `/metrics` on the API port would have been public                                                                                                        | Medium   | Separate listener, own port, optional constant-time bearer token, boot warning when exposed |
| S7  | `APP_DEBUG=true` logs request bodies (redacted but still sensitive)                                                                                                                           | Low      | Documented as development only. Not changed                                                 |
| S8  | `/health` is public and returns dependency details                                                                                                                                            | Low      | Noted, not changed (behaviour change for existing consumers). Restrict at the ingress       |
| S9  | OTLP endpoint without TLS/headers guidance                                                                                                                                                    | Low      | Production section documents headers, Collector and scrubbing                               |

## Correctness and gaps

| #   | Finding                                                                                                                                                                  | Fix                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| G1  | No `x-request-id` response header, no correlation id, no trace id in responses or error bodies (**verified**)                                                            | Ids on responses, Problem Details, logs and spans. CORS exposes the headers and allows the inbound ones |
| G2  | Correlation lost at the queue: a job's log lines couldn't be tied to the request that enqueued it                                                                        | `CorrelationIdPropagator` + `bullmq-otel`; worker restores correlation and job ids into CLS             |
| G3  | HTTP server spans lacked `http.route` and were named only `GET`/`POST`; the duration metric had no route label (**verified**). No `http.server.active_requests`          | Route bound on response finish; active-requests middleware                                              |
| G4  | `APP_LOG_SERVICE=console` still shipped logs over OTLP; `opentelemetry` duplicated every record and printed nothing to stdout. The docs claimed otherwise (**verified**) | Log pipeline rebuilt: one stdout stream, optional single OTLP copy                                      |
| G5  | Pretty-printing (`pino-pretty`) was the only stdout format, including in `.env.docker` (production image)                                                                | `json` mode added and used in `.env.docker`; warning when `console` is used when deployed               |
| G6  | `{}` placeholder transport targets, `console.log`/`console.error` in `main.ts` and shutdown                                                                              | Removed; structured boot logs                                                                           |
| G7  | No Nest core spans. `instrumentation-nestjs-core` supports Nest `<12`                                                                                                    | Documented; `@Traced()` / `TracingService` for custom spans                                             |
| G8  | `.env.example`: spaces in `OTEL_RESOURCE_ATTRIBUTES`, deprecated `deployment.environment`, duplicate `service.name`, service name with spaces                            | Fixed; SDK sets `deployment.environment.name`                                                           |
| G9  | Docs said there was no `/metrics`, described a log-sending model that didn't match the code                                                                              | Docs rewritten                                                                                          |
| G10 | No API for custom spans and metrics                                                                                                                                      | `TracingModule`, `MetricsModule` (global)                                                               |

## Performance and cost

| #   | Finding                                                                                                                                                                                       | Fix                                                                                                         |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| P1  | 100 % trace sampling everywhere, and trusting any remote parent's decision                                                                                                                    | 10 % `parentbased_traceidratio` default when deployed; operator-overridable; Collector tail sampling advice |
| P2  | About 10 Express router spans per request plus `net.connect`, `pg-pool.connect` and BullMQ housekeeping root spans (**verified**). Span count roughly halved after the allow-list and filters | Instrumentation allow-list, `ignoreConnectSpans`, `requireParentSpan`, noise-filtering span processor       |
| P3  | Metrics pushed every 5 s in production                                                                                                                                                        | 30 s default when deployed                                                                                  |
| P4  | Production span batch sizes smaller than the SDK defaults, staging treated as development                                                                                                     | SDK defaults, `OTEL_BSP_*` tunable; staging counts as deployed                                              |
| P5  | No OTLP compression                                                                                                                                                                           | gzip by default when deployed                                                                               |
| P6  | Pretty-printing used in production (see G5) is costly and unparseable                                                                                                                         | `json` mode writes through an asynchronous destination (flushed on shutdown, verified with SIGTERM)         |
| P7  | Unbounded attribute length                                                                                                                                                                    | `attributeValueLengthLimit` 4096                                                                            |
| P8  | Probes and CORS preflights traced                                                                                                                                                             | Ignored by the HTTP instrumentation                                                                         |

## Known limitations

- Prometheus scrape names have no unit suffixes (`http_server_request_duration`), unlike the Collector / OTLP-receiver translation. Choose one path per environment.
- Head sampling drops most error traces; use Collector tail sampling if you need all of them.
- `NodeSDK` is kept. OpenTelemetry's replacement (`startNodeSdk`) is still marked under active development.
- No Nest controller/guard/pipe spans until the upstream instrumentation supports Nest 12.
- Not changed on purpose: public `/health` detail, `APP_DEBUG` body logging.

## Verification performed

- Unit: new specs for ids, propagator, sanitiser, log mixin, metrics handler and config, telemetry defaults and filters, trace middleware, tracing service, `@Traced`, job context. Full suite: 396 tests green; coverage thresholds pass.
- End to end: new `test/observability.e2e-spec.ts` plus the existing suites (134 tests green).
- Runtime against an OTLP sink with real Postgres, Redis and BullMQ: ids echoed and replaced as specified, JSON log fields present, single trace HTTP → `add email.send` → `process email` → `complete email`, no email or token in any span, Prometheus endpoint 401/200/404/405 behaviour, clean flush on SIGTERM.
- `typecheck`, `lint` and `build` clean.
