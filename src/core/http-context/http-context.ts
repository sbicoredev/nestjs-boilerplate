import { Injectable } from "@nestjs/common";
import { isSpanContextValid, trace } from "@opentelemetry/api";
import { ClsService } from "nestjs-cls";

import { CLS_CORRELATION_ID } from "../observability/observability.constants.js";

/**
 * Read access to the ids of the current request. Every getter returns
 * undefined outside a request (probe routes, bootstrap, tests that bypass
 * the middleware).
 */
@Injectable()
export class HttpContext {
  constructor(private readonly clsService: ClsService) {}

  /** Id of this HTTP request on this service (one per hop). */
  public getRequestId() {
    return this.clsService.getId();
  }

  /** Id of the whole business transaction; equals the request id at its origin. */
  public getCorrelationId(): string | undefined {
    return this.clsService.get<string | undefined>(CLS_CORRELATION_ID);
  }

  /** W3C trace id of the active span, when tracing is on. */
  public getTraceId(): string | undefined {
    return this.activeSpanContext()?.traceId;
  }

  public getSpanId(): string | undefined {
    return this.activeSpanContext()?.spanId;
  }

  private activeSpanContext() {
    const spanContext = trace.getActiveSpan()?.spanContext();
    return spanContext && isSpanContextValid(spanContext)
      ? spanContext
      : undefined;
  }
}
