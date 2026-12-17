import {
  type Context,
  createContextKey,
  type TextMapGetter,
  type TextMapPropagator,
  type TextMapSetter,
} from "@opentelemetry/api";
import { ClsServiceManager } from "nestjs-cls";

import {
  CLS_CORRELATION_ID,
  X_CORRELATION_ID,
} from "../observability.constants.js";
import { sanitizeInboundId } from "./request-ids.js";

/** Context key holding the correlation id extracted from a carrier. */
export const CORRELATION_ID_KEY = createContextKey("app.correlation_id");

/** The correlation id of the current execution, from OTel context or CLS. */
export function currentCorrelationId(context?: Context): string | undefined {
  const fromContext = context?.getValue(CORRELATION_ID_KEY);
  if (typeof fromContext === "string") {
    return fromContext;
  }
  try {
    const cls = ClsServiceManager.getClsService();
    if (cls.isActive()) {
      return cls.get<string | undefined>(CLS_CORRELATION_ID);
    }
  } catch {
    // CLS not initialised (e.g. before the app module is created).
  }
  return undefined;
}

/**
 * Carries `x-correlation-id` wherever OpenTelemetry carries `traceparent`:
 * outgoing HTTP requests (http/undici instrumentations) and BullMQ jobs
 * (bullmq-otel serialises the active context with the global propagator).
 *
 * It deliberately does NOT carry `x-request-id`: that one identifies a single
 * hop and every service generates its own.
 */
export class CorrelationIdPropagator implements TextMapPropagator {
  inject(context: Context, carrier: unknown, setter: TextMapSetter): void {
    const correlationId = currentCorrelationId(context);
    if (correlationId) {
      setter.set(carrier, X_CORRELATION_ID, correlationId);
    }
  }

  extract(context: Context, carrier: unknown, getter: TextMapGetter): Context {
    const raw = getter.get(carrier, X_CORRELATION_ID);
    const correlationId = sanitizeInboundId(raw);
    return correlationId
      ? context.setValue(CORRELATION_ID_KEY, correlationId)
      : context;
  }

  fields(): string[] {
    return [X_CORRELATION_ID];
  }
}
