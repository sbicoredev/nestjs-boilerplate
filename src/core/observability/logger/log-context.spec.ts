import { trace } from "@opentelemetry/api";
import { afterEach, describe, expect, it, vi } from "vitest";

import { logContextMixin } from "./log-context.js";

afterEach(() => vi.restoreAllMocks());

describe("logContextMixin", () => {
  it("adds nothing outside a request and without a span", () => {
    expect(logContextMixin()).toEqual({});
  });

  it("adds trace_id, span_id and trace_flags from the active span", () => {
    vi.spyOn(trace, "getActiveSpan").mockReturnValue({
      spanContext: () => ({
        traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
        spanId: "00f067aa0ba902b7",
        traceFlags: 1,
      }),
    } as never);
    expect(logContextMixin()).toEqual({
      trace_id: "4bf92f3577b34da6a3ce929d0e0e4736",
      span_id: "00f067aa0ba902b7",
      trace_flags: "01",
    });
  });

  it("ignores an invalid (all-zero) span context", () => {
    vi.spyOn(trace, "getActiveSpan").mockReturnValue({
      spanContext: () => ({
        traceId: "0".repeat(32),
        spanId: "0".repeat(16),
        traceFlags: 0,
      }),
    } as never);
    expect(logContextMixin()).toEqual({});
  });
});
