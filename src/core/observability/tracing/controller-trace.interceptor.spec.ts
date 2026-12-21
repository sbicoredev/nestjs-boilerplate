import "reflect-metadata";

import { BadRequestException, type ExecutionContext } from "@nestjs/common";
import { context, SpanKind, trace } from "@opentelemetry/api";
import { lastValueFrom, Observable, of, Subject, throwError } from "rxjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ControllerTraceInterceptor } from "./controller-trace.interceptor.js";
import { NoTrace } from "./no-trace.decorator.js";

class OrdersController {
  findAll() {
    return [];
  }

  @NoTrace()
  quiet() {
    return [];
  }
}

@NoTrace()
class NoisyController {
  tick() {
    return 1;
  }
}

function executionContext(
  controller: new () => object,
  handlerName: string,
  type = "http"
) {
  return {
    getType: () => type,
    getClass: () => controller,
    getHandler: () =>
      (controller.prototype as Record<string, () => unknown>)[handlerName],
  } as unknown as ExecutionContext;
}

describe("ControllerTraceInterceptor", () => {
  const interceptor = new ControllerTraceInterceptor();
  let span: {
    end: ReturnType<typeof vi.fn>;
    recordException: ReturnType<typeof vi.fn>;
    setStatus: ReturnType<typeof vi.fn>;
    setAttribute: ReturnType<typeof vi.fn>;
    addEvent: ReturnType<typeof vi.fn>;
  };
  let startSpan: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    span = {
      end: vi.fn(),
      recordException: vi.fn(),
      setStatus: vi.fn(),
      setAttribute: vi.fn(),
      addEvent: vi.fn(),
    };
    startSpan = vi.fn().mockReturnValue(span);
    vi.spyOn(trace, "getTracer").mockReturnValue({ startSpan } as never);
    vi.spyOn(trace, "getActiveSpan").mockReturnValue({
      isRecording: () => true,
    } as never);
  });

  afterEach(() => vi.restoreAllMocks());

  const handle = (source: Observable<unknown> = of("ok")) => ({
    handle: vi.fn(() => source),
  });

  describe("when it does not trace", () => {
    it("passes a non-HTTP context straight through", () => {
      const next = handle();

      const result = interceptor.intercept(
        executionContext(OrdersController, "findAll", "rpc"),
        next
      );

      expect(result).toBe(next.handle.mock.results[0]?.value);
      expect(startSpan).not.toHaveBeenCalled();
    });

    it("passes through when there is no sampled parent span", () => {
      vi.spyOn(trace, "getActiveSpan").mockReturnValue(undefined);
      const next = handle();

      interceptor.intercept(
        executionContext(OrdersController, "findAll"),
        next
      );

      expect(startSpan).not.toHaveBeenCalled();
      expect(next.handle).toHaveBeenCalledOnce();
    });

    it.each([
      ["a handler marked @NoTrace()", OrdersController, "quiet"],
      ["a controller marked @NoTrace()", NoisyController, "tick"],
    ] as const)("skips %s", (_label, controller, handler) => {
      interceptor.intercept(executionContext(controller, handler), handle());

      expect(startSpan).not.toHaveBeenCalled();
    });
  });

  describe("when it traces", () => {
    it("starts one internal span named Controller.handler", async () => {
      await lastValueFrom(
        interceptor.intercept(
          executionContext(OrdersController, "findAll"),
          handle()
        )
      );

      expect(startSpan).toHaveBeenCalledOnce();
      expect(startSpan).toHaveBeenCalledWith("OrdersController.findAll", {
        kind: SpanKind.INTERNAL,
        attributes: {
          "code.function.name": "OrdersController.findAll",
          "app.layer": "controller",
        },
      });
    });

    it("runs the handler inside the span's context, so child spans attach to it", async () => {
      const seen: unknown[] = [];
      const withSpy = vi
        .spyOn(context, "with")
        .mockImplementation((ctx, fn) => {
          seen.push(trace.getSpan(ctx));
          return fn();
        });

      await lastValueFrom(
        interceptor.intercept(
          executionContext(OrdersController, "findAll"),
          handle()
        )
      );

      expect(withSpy).toHaveBeenCalledOnce();
      expect(seen).toEqual([span]);
    });

    it("emits the handler's values unchanged and ends the span on completion", async () => {
      const result = await lastValueFrom(
        interceptor.intercept(
          executionContext(OrdersController, "findAll"),
          handle(of({ id: 1 }))
        )
      );

      expect(result).toEqual({ id: 1 });
      expect(span.end).toHaveBeenCalledOnce();
      expect(span.setStatus).not.toHaveBeenCalled();
    });

    it("marks the span failed for an unexpected error and re-emits it", async () => {
      const boom = new Error("boom");

      await expect(
        lastValueFrom(
          interceptor.intercept(
            executionContext(OrdersController, "findAll"),
            handle(throwError(() => boom))
          )
        )
      ).rejects.toBe(boom);

      expect(span.recordException).toHaveBeenCalledWith(boom);
      expect(span.end).toHaveBeenCalledOnce();
    });

    it("treats a 4xx as normal control flow, not a failed span", async () => {
      await expect(
        lastValueFrom(
          interceptor.intercept(
            executionContext(OrdersController, "findAll"),
            handle(throwError(() => new BadRequestException("bad")))
          )
        )
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(span.setAttribute).toHaveBeenCalledWith(
        "http.response.status_code",
        400
      );
      expect(span.setStatus).not.toHaveBeenCalled();
      expect(span.end).toHaveBeenCalledOnce();
    });

    it("ends the span when the client goes away before the handler finishes", () => {
      const source = new Subject<string>();
      const subscription = interceptor
        .intercept(
          executionContext(OrdersController, "findAll"),
          handle(source)
        )
        .subscribe();

      expect(span.end).not.toHaveBeenCalled();
      subscription.unsubscribe();

      expect(span.end).toHaveBeenCalledOnce();
      expect(source.observed).toBe(false);
    });

    it("never ends the span twice", async () => {
      const observable = interceptor.intercept(
        executionContext(OrdersController, "findAll"),
        handle(of("a"))
      );

      const subscription = observable.subscribe();
      await Promise.resolve();
      subscription.unsubscribe();

      expect(span.end).toHaveBeenCalledOnce();
    });
  });
});
