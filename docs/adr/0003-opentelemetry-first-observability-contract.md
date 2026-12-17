# 3. One observability contract: ids, OpenTelemetry, a separate metrics port

Date: 2026-12-15

## Status

Accepted

## Context

An audit of the running app (see [the audit](../operations/observability-audit.md)) found gaps that all trace back to the lack of one agreed contract for identifiers, signals and what may leave the process: no correlation id across the queue, secrets in URLs and Redis statements on spans and logs, spans without `http.route`, duplicated or misrouted logs depending on `APP_LOG_SERVICE`, and no metrics endpoint.

Options considered:

- Keep ad-hoc request ids and rely on auto-instrumentation defaults. Cheapest, but leaves the leaks and gives no cross-service or cross-job correlation.
- Correlate only through the W3C trace id. A trace id is per trace and sampling drops 90 % of them in production, so it can't be the only handle for support and logs. A separate correlation id survives unsampled requests and spans several traces (a user flow).
- Expose `/metrics` on the API port. Simple, but it sits next to public routes and is one ingress rule away from being public.
- Add a custom metrics SDK or a Nest-specific tracing library. More code to own; `instrumentation-nestjs-core` doesn't support Nest 12 anyway.

## Decision

- Three ids on every request, in logs, spans, response headers and error bodies: **request id** (`x-request-id`, this hop), **correlation id** (`x-correlation-id`, a flow, propagated across HTTP and into BullMQ jobs by a custom OTel propagator) and **trace id/span id** (W3C `traceparent`). Inbound ids are accepted only in a strict format and otherwise replaced.
- Everything that may carry secrets is scrubbed **at the source**: sensitive query parameters in logs and spans, and Redis statements recorded by command name only.
- OpenTelemetry stays the single telemetry path. Defaults are environment-aware (10 % parent-based sampling, gzip, 30 s metric interval, an instrumentation allow-list) and every default is overridable with the standard `OTEL_*` variables.
- Logs: `json` mode for stdout shipping, `opentelemetry` mode for stdout plus one OTLP copy. `console` (pretty) is for development.
- Metrics: OTLP push **and** a Prometheus scrape listener on its own port (default 9464), optionally token-protected, never on the API port.
- `TracingService`, `@Traced()` and `MetricsService` are the small, global API for custom spans and metrics.

## Consequences

A support ticket's `x-request-id`/`x-correlation-id` (or the `traceId` in the error body) leads to the logs and, if sampled, the trace, including the queue job it triggered.

We own a handful of small pieces (propagator, id resolution, sanitiser, route binding, noise filter) that must be revisited when the OTel packages change: the route binding relies on the HTTP instrumentation reading `rpcMetadata.route` when the response closes, and the Prometheus exporter's names have no unit suffixes (see the [metrics section](../operations/observability.md#metrics)).

There are no Nest controller/guard spans until `instrumentation-nestjs-core` supports Nest 12. Head sampling at 10 % drops most error traces; use Collector tail sampling when error traces must be complete.

The metrics listener is one more port to protect (NetworkPolicy first, bearer token as defence in depth), and `pino-opentelemetry-transport` was removed in favour of the pino instrumentation, so OTLP logs and stdout come from one pipeline.

Reopen this if OpenTelemetry's `startNodeSdk` replaces `NodeSDK`, or if the team moves to a Collector-only metrics path (then the scrape listener can be disabled with `METRICS_ENABLED=false`).
