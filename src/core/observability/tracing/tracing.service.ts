import { Injectable } from "@nestjs/common";
import {
  type Attributes,
  type Span,
  SpanKind,
  SpanStatusCode,
  trace,
} from "@opentelemetry/api";

export const TRACER_NAME = "app";

export interface SpanOptions {
  attributes?: Attributes;
  kind?: SpanKind;
}

/**
 * Runs `fn` inside a new active span. The span ends when `fn` settles; a
 * thrown error is recorded on it (message, type and stack) and re-thrown
 * unchanged. Without an initialised SDK the tracer is a no-op, so this is
 * safe (and nearly free) in tests and with OTEL_SDK_DISABLED=true.
 */
export function runInSpan<T>(
  name: string,
  fn: (span: Span) => Promise<T> | T,
  options: SpanOptions = {}
): Promise<T> {
  return trace.getTracer(TRACER_NAME).startActiveSpan(
    name,
    {
      attributes: options.attributes,
      kind: options.kind ?? SpanKind.INTERNAL,
    },
    async (span) => {
      try {
        return await fn(span);
      } catch (error) {
        recordSpanError(span, error);
        throw error;
      } finally {
        span.end();
      }
    }
  );
}

export function recordSpanError(span: Span, error: unknown): void {
  span.recordException(error instanceof Error ? error : String(error));
  span.setStatus({
    code: SpanStatusCode.ERROR,
    message: error instanceof Error ? error.message : String(error),
  });
}

/**
 * Injectable facade over the OpenTelemetry tracing API, for business spans
 * that auto-instrumentation cannot know about ("charge card", "render pdf").
 *
 * Prefer the `@Traced()` decorator for whole methods; use this when only a
 * part of a method needs a span, or to enrich the current one.
 */
@Injectable()
export class TracingService {
  withSpan<T>(
    name: string,
    fn: (span: Span) => Promise<T> | T,
    options?: SpanOptions
  ): Promise<T> {
    return runInSpan(name, fn, options);
  }

  /** The span that is active right now (the HTTP server span in a handler). */
  getActiveSpan(): Span | undefined {
    return trace.getActiveSpan();
  }

  /** Adds attributes to the active span, if any. Never put PII in them. */
  setAttributes(attributes: Attributes): void {
    trace.getActiveSpan()?.setAttributes(attributes);
  }

  addEvent(name: string, attributes?: Attributes): void {
    trace.getActiveSpan()?.addEvent(name, attributes);
  }

  recordException(error: unknown): void {
    const span = trace.getActiveSpan();
    if (span) {
      recordSpanError(span, error);
    }
  }
}
