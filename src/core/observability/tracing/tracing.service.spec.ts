import { SpanStatusCode, trace } from "@opentelemetry/api";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Traced } from "./traced.decorator.js";
import { runInSpan, TracingService } from "./tracing.service.js";

afterEach(() => vi.restoreAllMocks());

function fakeTracer() {
  const span = {
    end: vi.fn(),
    recordException: vi.fn(),
    setStatus: vi.fn(),
    setAttributes: vi.fn(),
    addEvent: vi.fn(),
  };
  const startActiveSpan = vi.fn(
    (_name: string, _options: unknown, fn: (s: unknown) => unknown) => fn(span)
  );
  vi.spyOn(trace, "getTracer").mockReturnValue({ startActiveSpan } as never);
  return { span, startActiveSpan };
}

describe("runInSpan", () => {
  it("returns the result and always ends the span", async () => {
    const { span, startActiveSpan } = fakeTracer();
    await expect(runInSpan("work", () => 42)).resolves.toBe(42);
    expect(startActiveSpan).toHaveBeenCalledWith(
      "work",
      expect.anything(),
      expect.any(Function)
    );
    expect(span.end).toHaveBeenCalledOnce();
  });

  it("records a failure on the span and rethrows the original error", async () => {
    const { span } = fakeTracer();
    const boom = new Error("boom");
    await expect(runInSpan("work", () => Promise.reject(boom))).rejects.toBe(
      boom
    );
    expect(span.recordException).toHaveBeenCalledWith(boom);
    expect(span.setStatus).toHaveBeenCalledWith({
      code: SpanStatusCode.ERROR,
      message: "boom",
    });
    expect(span.end).toHaveBeenCalledOnce();
  });
});

describe("@Traced", () => {
  class Sample {
    @Traced()
    double(n: number) {
      return n * 2;
    }

    @Traced("custom.name")
    fail() {
      throw new Error("nope");
    }
  }

  it("names the span Class.method and keeps `this` and arguments", async () => {
    const { startActiveSpan } = fakeTracer();
    await expect(new Sample().double(4)).resolves.toBe(8);
    expect(startActiveSpan.mock.calls[0]?.[0]).toBe("Sample.double");
  });

  it("supports a custom name and propagates errors", async () => {
    const { startActiveSpan } = fakeTracer();
    await expect(new Sample().fail()).rejects.toThrow("nope");
    expect(startActiveSpan.mock.calls[0]?.[0]).toBe("custom.name");
  });
});

describe("TracingService", () => {
  it("enriches the active span and is a no-op without one", () => {
    const service = new TracingService();
    expect(() => {
      service.setAttributes({ a: 1 });
      service.addEvent("e");
      service.recordException(new Error("x"));
    }).not.toThrow();

    const { span } = fakeTracer();
    vi.spyOn(trace, "getActiveSpan").mockReturnValue(span as never);
    service.setAttributes({ a: 1 });
    service.addEvent("e", { k: "v" });
    service.recordException("plain string");
    expect(span.setAttributes).toHaveBeenCalledWith({ a: 1 });
    expect(span.addEvent).toHaveBeenCalledWith("e", { k: "v" });
    expect(span.recordException).toHaveBeenCalledWith("plain string");
  });
});
