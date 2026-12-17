/** Header carrying the id of ONE HTTP request handled by ONE service (per hop). */
export const X_REQUEST_ID = "x-request-id";

/**
 * Header carrying the id of a whole business transaction. It survives every
 * hop (HTTP calls, BullMQ jobs). When the caller sends none, the first
 * service in the chain uses its request id as the correlation id.
 */
export const X_CORRELATION_ID = "x-correlation-id";

/** Response header exposing the W3C trace id, so support can find the trace. */
export const X_TRACE_ID = "x-trace-id";

/** Headers browsers may read from cross-origin responses (CORS expose list). */
export const EXPOSED_OBSERVABILITY_HEADERS = [
  X_REQUEST_ID,
  X_CORRELATION_ID,
  X_TRACE_ID,
];

/** CLS keys (see HttpContext). */
export const CLS_CORRELATION_ID = "observability.correlationId";
export const CLS_JOB_ID = "observability.jobId";

/** Span attribute names. `app.*` are ours; the rest follow OTel semconv. */
export const ATTR_REQUEST_ID = "app.request.id";
export const ATTR_CORRELATION_ID = "app.correlation.id";
export const ATTR_ENDUSER_ID = "enduser.id";
export const ATTR_ENDUSER_ROLE = "enduser.role";

/** Log field names (snake_case, matching the OTel log data model). */
export const LOG_REQUEST_ID = "request_id";
export const LOG_CORRELATION_ID = "correlation_id";
export const LOG_JOB_ID = "job_id";
export const LOG_TRACE_ID = "trace_id";
export const LOG_SPAN_ID = "span_id";
export const LOG_TRACE_FLAGS = "trace_flags";

/**
 * Query-string parameters whose values must never reach logs or spans.
 * Matched case-insensitively.
 */
export const SENSITIVE_QUERY_PARAMS = [
  "token",
  "access_token",
  "refresh_token",
  "id_token",
  "code",
  "password",
  "secret",
  "client_secret",
  "key",
  "api_key",
  "apikey",
  "auth",
  "authorization",
  "signature",
  "sig",
  "otp",
  "session",
  "sessionid",
];

/** Paths that are never worth a span or an access-log line. */
export const PROBE_PATHS = new Set([
  "/health",
  "/healthz",
  "/livez",
  "/readyz",
  "/metrics",
  "/favicon.ico",
]);
