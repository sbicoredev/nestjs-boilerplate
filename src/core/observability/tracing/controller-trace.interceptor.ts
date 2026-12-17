import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from "@nestjs/common";
import { context, SpanKind, trace } from "@opentelemetry/api";
import { Observable } from "rxjs";

import {
  hasRecordingParent,
  recordFailure,
  spanAttributes,
} from "./auto-trace.js";
import { NO_TRACE_METADATA } from "./no-trace.decorator.js";
import { TRACER_NAME } from "./tracing.service.js";

/**
 * One span per controller handler: "UsersController.findAll".
 *
 * An interceptor (not method patching) is the only reliable hook here: Nest
 * captures controller methods when it registers routes, before any
 * onModuleInit hook could replace them.
 */
@Injectable()
export class ControllerTraceInterceptor implements NestInterceptor {
  intercept(
    executionContext: ExecutionContext,
    next: CallHandler
  ): Observable<unknown> {
    if (executionContext.getType() !== "http" || !hasRecordingParent()) {
      return next.handle();
    }
    const controller = executionContext.getClass();
    const handler = executionContext.getHandler();
    if (
      Reflect.getMetadata(NO_TRACE_METADATA, controller) ||
      Reflect.getMetadata(NO_TRACE_METADATA, handler)
    ) {
      return next.handle();
    }

    const name = `${controller.name}.${handler.name}`;
    const span = trace.getTracer(TRACER_NAME).startSpan(name, {
      kind: SpanKind.INTERNAL,
      attributes: spanAttributes(name, "controller"),
    });
    const spanContext = trace.setSpan(context.active(), span);

    return new Observable((subscriber) => {
      let ended = false;
      const end = (error?: unknown) => {
        if (ended) {
          return;
        }
        ended = true;
        if (error !== undefined) {
          recordFailure(span, error);
        }
        span.end();
      };
      // The handler runs when the observable is subscribed, so subscribe
      // inside the span's context: services and queries then become children.
      const subscription = context.with(spanContext, () =>
        next.handle().subscribe({
          next: (value) => subscriber.next(value),
          error: (error: unknown) => {
            end(error);
            subscriber.error(error);
          },
          complete: () => {
            end();
            subscriber.complete();
          },
        })
      );
      return () => {
        end();
        subscription.unsubscribe();
      };
    });
  }
}
