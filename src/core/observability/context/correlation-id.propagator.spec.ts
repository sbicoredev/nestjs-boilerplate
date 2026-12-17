import { ROOT_CONTEXT } from "@opentelemetry/api";
import { describe, expect, it } from "vitest";

import {
  CORRELATION_ID_KEY,
  CorrelationIdPropagator,
  currentCorrelationId,
} from "./correlation-id.propagator.js";

const setter = {
  set: (c: Record<string, string>, k: string, v: string) => {
    c[k] = v;
  },
};
const getter = {
  get: (c: Record<string, string>, k: string) => c[k],
  keys: (c: Record<string, string>) => Object.keys(c),
};

describe("CorrelationIdPropagator", () => {
  const propagator = new CorrelationIdPropagator();

  it("extracts a safe x-correlation-id into the context", () => {
    const ctx = propagator.extract(
      ROOT_CONTEXT,
      { "x-correlation-id": "flow-12345678" },
      getter
    );
    expect(ctx.getValue(CORRELATION_ID_KEY)).toBe("flow-12345678");
  });

  it("ignores an unsafe or missing header", () => {
    for (const carrier of [{ "x-correlation-id": "bad value" }, {}]) {
      const ctx = propagator.extract(ROOT_CONTEXT, carrier, getter);
      expect(ctx.getValue(CORRELATION_ID_KEY)).toBeUndefined();
    }
  });

  it("injects the id from the context, and never the request id", () => {
    const carrier: Record<string, string> = {};
    propagator.inject(
      ROOT_CONTEXT.setValue(CORRELATION_ID_KEY, "flow-12345678"),
      carrier,
      setter
    );
    expect(carrier).toEqual({ "x-correlation-id": "flow-12345678" });
  });

  it("injects nothing when there is no correlation id", () => {
    const carrier: Record<string, string> = {};
    propagator.inject(ROOT_CONTEXT, carrier, setter);
    expect(carrier).toEqual({});
    expect(propagator.fields()).toEqual(["x-correlation-id"]);
  });

  it("currentCorrelationId is undefined outside any context", () => {
    expect(currentCorrelationId()).toBeUndefined();
  });
});
