import type { IncomingMessage } from "node:http";

import { uuidv7 } from "~/common/utils/uuidv7.js";

import { X_CORRELATION_ID, X_REQUEST_ID } from "../observability.constants.js";

/**
 * An inbound id is accepted only if it is 8-128 characters of
 * `[A-Za-z0-9._:-]` starting with an alphanumeric. That covers UUIDs, ULIDs,
 * nginx `$request_id` (32 hex) and most gateway formats, while keeping
 * whitespace, control characters, quotes and unbounded lengths out of logs,
 * headers and metric/trace backends (log forging, index bloat).
 */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u;

export interface RequestIds {
  requestId: string;
  correlationId: string;
}

/** Returns the id if it is safe to trust, otherwise undefined. */
export function sanitizeInboundId(value: unknown): string | undefined {
  const candidate = Array.isArray(value) ? value[0] : value;
  if (typeof candidate !== "string") {
    return;
  }
  const trimmed = candidate.trim();
  return SAFE_ID.test(trimmed) ? trimmed : undefined;
}

// Memoised per request object, so every consumer (pino's genReqId, the CLS
// middleware, the tracing middleware) agrees on the same ids no matter which
// of them runs first. Weak keys: no cleanup needed.
const cache = new WeakMap<object, RequestIds>();

/**
 * Resolves the request id and correlation id of an inbound request.
 *
 * - requestId: the caller's `x-request-id` if safe, else a fresh UUIDv7.
 * - correlationId: the caller's `x-correlation-id` if safe, else the request
 *   id (this service is then the origin of the transaction).
 *
 * Side effect (first call only): mirrors the ids onto `req.id` and the
 * request headers, which is where the rest of the app looks for them.
 */
export function resolveRequestIds(
  req: Pick<IncomingMessage, "headers"> & { id?: unknown }
): RequestIds {
  const cached = cache.get(req);
  if (cached) {
    return cached;
  }

  const requestId = sanitizeInboundId(req.headers[X_REQUEST_ID]) ?? uuidv7();
  const correlationId =
    sanitizeInboundId(req.headers[X_CORRELATION_ID]) ?? requestId;

  req.headers[X_REQUEST_ID] = requestId;
  req.headers[X_CORRELATION_ID] = correlationId;
  req.id = requestId;

  const ids = { requestId, correlationId };
  cache.set(req, ids);
  return ids;
}
