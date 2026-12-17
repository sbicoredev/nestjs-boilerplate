import { isSpanContextValid, trace } from "@opentelemetry/api";
import { ClsServiceManager } from "nestjs-cls";

import { currentCorrelationId } from "../context/correlation-id.propagator.js";
import {
  CLS_JOB_ID,
  LOG_CORRELATION_ID,
  LOG_JOB_ID,
  LOG_SPAN_ID,
  LOG_TRACE_FLAGS,
  LOG_TRACE_ID,
} from "../observability.constants.js";

/**
 * pino `mixin`: runs on EVERY log call, in the async context of the caller,
 * and adds the ids that tie a log line to its business transaction, its
 * queue job and its trace. It is independent of which logger instance wrote
 * the line, so it also covers logs written from BullMQ workers.
 *
 * `request_id` is not added here: pino-http binds it on the request-scoped
 * child logger (`customAttributeKeys.reqId`), and adding it again would
 * emit a duplicate JSON key.
 */
export function logContextMixin(): Record<string, string> {
  const fields: Record<string, string> = {};

  const correlationId = currentCorrelationId();
  if (correlationId) {
    fields[LOG_CORRELATION_ID] = correlationId;
  }

  try {
    const cls = ClsServiceManager.getClsService();
    if (cls.isActive()) {
      const jobId = cls.get<string | undefined>(CLS_JOB_ID);
      if (jobId) {
        fields[LOG_JOB_ID] = jobId;
      }
    }
  } catch {
    // CLS not initialised yet (bootstrap logs).
  }

  const spanContext = trace.getActiveSpan()?.spanContext();
  if (spanContext && isSpanContextValid(spanContext)) {
    fields[LOG_TRACE_ID] = spanContext.traceId;
    fields[LOG_SPAN_ID] = spanContext.spanId;
    fields[LOG_TRACE_FLAGS] = spanContext.traceFlags
      .toString(16)
      .padStart(2, "0");
  }

  return fields;
}
