import { HttpException } from "@nestjs/common";
import { type Span, SpanKind, trace } from "@opentelemetry/api";

import { recordSpanError, TRACER_NAME } from "./tracing.service.js";

export type TraceLayer = "controller" | "service" | "repository";

/** True when there is a sampled parent. Skipping otherwise avoids root spans from
 *  background work and makes unsampled requests (90 % in production) nearly free. */
export function hasRecordingParent(): boolean {
  return trace.getActiveSpan()?.isRecording() === true;
}

/** Client errors (4xx) are normal control flow: record them, don't mark the span failed. */
export function recordFailure(span: Span, error: unknown): void {
  if (error instanceof HttpException && error.getStatus() < 500) {
    span.setAttribute("http.response.status_code", error.getStatus());
    span.addEvent("exception", {
      "exception.type": error.constructor.name,
      "exception.message": error.message,
    });
    return;
  }
  recordSpanError(span, error);
}

export function spanAttributes(name: string, layer: TraceLayer) {
  return { "code.function.name": name, "app.layer": layer };
}

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  typeof (value as PromiseLike<unknown> | undefined)?.then === "function";

/**
 * Runs `fn` in a child span without changing its return type: sync stays sync,
 * a returned promise is returned as-is (the span ends when it settles).
 */
export function traceCall<T>(name: string, layer: TraceLayer, fn: () => T): T {
  if (!hasRecordingParent()) {
    return fn();
  }
  return trace
    .getTracer(TRACER_NAME)
    .startActiveSpan(
      name,
      { kind: SpanKind.INTERNAL, attributes: spanAttributes(name, layer) },
      (span) => {
        let result: T;
        try {
          result = fn();
        } catch (error) {
          recordFailure(span, error);
          span.end();
          throw error;
        }
        if (isThenable(result)) {
          // Observe the outcome on a side branch; the caller still gets the
          // original promise (and its rejection).
          result.then(
            () => span.end(),
            (error: unknown) => {
              recordFailure(span, error);
              span.end();
            }
          );
          return result;
        }
        span.end();
        return result;
      }
    );
}
