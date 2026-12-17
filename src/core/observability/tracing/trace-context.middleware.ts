import { Injectable, type NestMiddleware } from "@nestjs/common";
import { context, isSpanContextValid, trace } from "@opentelemetry/api";
import { getRPCMetadata, RPCType } from "@opentelemetry/core";

import type {
  NestNextFunction,
  NestRequest,
  NestResponse,
} from "~/common/types.js";

import { resolveRequestIds } from "../context/request-ids.js";
import {
  ATTR_CORRELATION_ID,
  ATTR_ENDUSER_ID,
  ATTR_ENDUSER_ROLE,
  ATTR_REQUEST_ID,
  X_TRACE_ID,
} from "../observability.constants.js";

/** The route template ("/api/todos/:id") Express matched, if any. */
export function matchedRoute(req: {
  baseUrl?: string;
  route?: { path?: unknown };
}): string | undefined {
  const path = req.route?.path;
  return typeof path === "string" ? `${req.baseUrl ?? ""}${path}` : undefined;
}

/**
 * Joins the HTTP server span (created by the http instrumentation before
 * Nest sees the request) to the rest of the telemetry:
 *
 * - stamps request and correlation ids on it, so a trace can be found from a
 *   log line or an error body (and the other way round);
 * - exposes the trace id as `x-trace-id`;
 * - once the response is written, records the matched route TEMPLATE. The
 *   http instrumentation only learns `http.route` from framework
 *   instrumentation, which is absent here, and without it spans are named
 *   just "GET" and `http.server.request.duration` cannot be split per
 *   endpoint. Requests that match no route get no `http.route`, which keeps
 *   the label's cardinality bounded (never the raw path).
 * - adds the authenticated user's id/role (set by JwtAuthGuard) on the span.
 */
@Injectable()
export class TraceContextMiddleware implements NestMiddleware {
  use(req: NestRequest, res: NestResponse, next: NestNextFunction): void {
    const span = trace.getActiveSpan();
    if (!span) {
      next();
      return;
    }

    const { requestId, correlationId } = resolveRequestIds(req);
    span.setAttribute(ATTR_REQUEST_ID, requestId);
    span.setAttribute(ATTR_CORRELATION_ID, correlationId);

    const spanContext = span.spanContext();
    if (isSpanContextValid(spanContext)) {
      res.setHeader(X_TRACE_ID, spanContext.traceId);
    }

    const rpcMetadata = getRPCMetadata(context.active());
    // 'finish' fires before 'close', which is when the instrumentation
    // reads the route and ends the span.
    res.once("finish", () => {
      const route = matchedRoute(req);
      if (route && rpcMetadata?.type === RPCType.HTTP) {
        rpcMetadata.route = route;
      }
      if (req.user) {
        span.setAttribute(ATTR_ENDUSER_ID, req.user.id);
        span.setAttribute(ATTR_ENDUSER_ROLE, req.user.role);
      }
    });

    next();
  }
}
