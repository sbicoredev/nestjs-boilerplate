import {
  BadRequestException,
  InternalServerErrorException,
} from "@nestjs/common";
import { SpanKind, trace } from "@opentelemetry/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  hasRecordingParent,
  recordFailure,
  spanAttributes,
  traceCall,
} from "./auto-trace.js";

function fakeSpan() {
  return {
    end: vi.fn(),
    recordException: vi.fn(),
    setStatus: vi.fn(),
    setAttribute: vi.fn(),
    addEvent: vi.fn(),
  };
}

/** Makes `trace` behave as if a sampled parent span is (or isn't) active. */
function setup(parentRecording: boolean | "none") {
  const span = fakeSpan();
  const startActiveSpan = vi.fn(
    (_name: string, _options: unknown, fn: (s: unknown) => unknown) => fn(span)
  );
  const getTracer = vi
    .spyOn(trace, "getTracer")
    .mockReturnValue({ startActiveSpan } as never);
  vi.spyOn(trace, "getActiveSpan").mockReturnValue(
    parentRecording === "none"
      ? undefined
      : ({ isRecording: () => parentRecording } as never)
  );
  return { span, startActiveSpan, getTracer };
}

afterEach(() => vi.restoreAllMocks());

describe("hasRecordingParent", () => {
  it.each([
    ["there is no active span", "none", false],
    ["the active span is not sampled", false, false],
    ["the active span is recording", true, true],
  ] as const)("is %s -> %s", (_label, parent, expected) => {
    setup(parent);
    expect(hasRecordingParent()).toBe(expected);
  });
});

describe("spanAttributes", () => {
  it("names the function and the layer", () => {
    expect(spanAttributes("UsersService.findAll", "service")).toEqual({
      "code.function.name": "UsersService.findAll",
      "app.layer": "service",
    });
  });
});

describe("recordFailure", () => {
  it("records a 4xx as an event with its status, without marking the span failed", () => {
    const span = fakeSpan();

    recordFailure(span as never, new BadRequestException("bad input"));

    expect(span.setAttribute).toHaveBeenCalledWith(
      "http.response.status_code",
      400
    );
    expect(span.addEvent).toHaveBeenCalledWith("exception", {
      "exception.type": "BadRequestException",
      "exception.message": "bad input",
    });
    expect(span.setStatus).not.toHaveBeenCalled();
    expect(span.recordException).not.toHaveBeenCalled();
  });

  it.each([
    ["a 5xx HttpException", new InternalServerErrorException("down")],
    ["an unexpected error", new Error("boom")],
  ])("marks the span failed for %s", (_label, error) => {
    const span = fakeSpan();

    recordFailure(span as never, error);

    expect(span.recordException).toHaveBeenCalledWith(error);
    expect(span.setStatus).toHaveBeenCalledWith(
      expect.objectContaining({ message: error.message })
    );
  });
});

describe("traceCall", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("just runs the function, with no span, when there is no sampled parent", () => {
    const { getTracer } = setup(false);

    expect(traceCall("work", "service", () => 7)).toBe(7);
    expect(getTracer).not.toHaveBeenCalled();
  });

  it("wraps a synchronous call in an internal child span and ends it", () => {
    const { span, startActiveSpan } = setup(true);

    const result = traceCall("UsersService.find", "service", () => "value");

    expect(result).toBe("value");
    expect(startActiveSpan).toHaveBeenCalledWith(
      "UsersService.find",
      {
        kind: SpanKind.INTERNAL,
        attributes: spanAttributes("UsersService.find", "service"),
      },
      expect.any(Function)
    );
    expect(span.end).toHaveBeenCalledOnce();
  });

  it("records, ends and rethrows when a synchronous call throws", () => {
    const { span } = setup(true);
    const boom = new Error("boom");

    expect(() =>
      traceCall("work", "service", () => {
        throw boom;
      })
    ).toThrow(boom);

    expect(span.recordException).toHaveBeenCalledWith(boom);
    expect(span.end).toHaveBeenCalledOnce();
  });

  it("returns the very same promise, and ends the span only once it settles", async () => {
    const { span } = setup(true);
    let resolve!: (value: string) => void;
    const pending = new Promise<string>((r) => {
      resolve = r;
    });

    const returned = traceCall("work", "repository", () => pending);

    expect(returned).toBe(pending);
    expect(span.end).not.toHaveBeenCalled();
    resolve("done");
    await expect(returned).resolves.toBe("done");
    expect(span.end).toHaveBeenCalledOnce();
    expect(span.recordException).not.toHaveBeenCalled();
  });

  it("records a rejection on the span while the caller still receives it", async () => {
    const { span } = setup(true);
    const boom = new Error("rejected");

    const returned = traceCall("work", "service", () => Promise.reject(boom));

    await expect(returned).rejects.toBe(boom);
    expect(span.recordException).toHaveBeenCalledWith(boom);
    expect(span.end).toHaveBeenCalledOnce();
  });

  it("does not mark a span failed for a rejected 4xx", async () => {
    const { span } = setup(true);

    await expect(
      traceCall("work", "service", () =>
        Promise.reject(new BadRequestException("nope"))
      )
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(span.setStatus).not.toHaveBeenCalled();
    expect(span.end).toHaveBeenCalledOnce();
  });
});
