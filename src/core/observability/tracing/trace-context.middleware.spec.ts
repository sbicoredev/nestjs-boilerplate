import { EventEmitter } from "node:events";

import { context, trace } from "@opentelemetry/api";
import { RPCType } from "@opentelemetry/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  matchedRoute,
  TraceContextMiddleware,
} from "./trace-context.middleware.js";

const ANY_REGEX = /x/u;
const rpcState = vi.hoisted(() => ({ metadata: undefined as unknown }));
vi.mock("@opentelemetry/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@opentelemetry/core")>()),
  getRPCMetadata: () => rpcState.metadata,
}));

afterEach(() => vi.restoreAllMocks());

function setup(
  options: { span?: boolean; user?: object; route?: string } = {}
) {
  const span = {
    setAttribute: vi.fn(),
    spanContext: () => ({
      traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
      spanId: "00f067aa0ba902b7",
      traceFlags: 1,
    }),
  };
  vi.spyOn(trace, "getActiveSpan").mockReturnValue(
    options.span === false ? undefined : (span as never)
  );
  const rpcMetadata = { type: RPCType.HTTP } as {
    type: unknown;
    route?: string;
  };
  rpcState.metadata = rpcMetadata;
  vi.spyOn(context, "active").mockReturnValue({} as never);

  const res = Object.assign(new EventEmitter(), { setHeader: vi.fn() });
  const req = {
    headers: {
      "x-request-id": "req-abcdef12",
      "x-correlation-id": "flow-1234567",
    },
    baseUrl: "",
    route: options.route ? { path: options.route } : undefined,
    user: options.user,
  };
  const next = vi.fn();
  new TraceContextMiddleware().use(req as never, res as never, next);
  return { span, rpcMetadata, res, req, next };
}

describe("TraceContextMiddleware", () => {
  it("stamps ids on the server span and exposes the trace id", () => {
    const { span, res, next } = setup();
    expect(span.setAttribute).toHaveBeenCalledWith(
      "app.request.id",
      "req-abcdef12"
    );
    expect(span.setAttribute).toHaveBeenCalledWith(
      "app.correlation.id",
      "flow-1234567"
    );
    expect(res.setHeader).toHaveBeenCalledWith(
      "x-trace-id",
      "4bf92f3577b34da6a3ce929d0e0e4736"
    );
    expect(next).toHaveBeenCalledOnce();
  });

  it("records the route TEMPLATE on the rpc metadata once the response is sent", () => {
    const { rpcMetadata, res } = setup({ route: "/api/todos/:id" });
    expect(rpcMetadata.route).toBeUndefined();
    res.emit("finish");
    expect(rpcMetadata.route).toBe("/api/todos/:id");
  });

  it("records no route when nothing matched (keeps cardinality bounded)", () => {
    const { rpcMetadata, res } = setup();
    res.emit("finish");
    expect(rpcMetadata.route).toBeUndefined();
  });

  it("adds the authenticated user to the span at the end", () => {
    const { span, res } = setup({ user: { id: "u1", role: "admin" } });
    res.emit("finish");
    expect(span.setAttribute).toHaveBeenCalledWith("enduser.id", "u1");
    expect(span.setAttribute).toHaveBeenCalledWith("enduser.role", "admin");
  });

  it("is a transparent pass-through without an active span (tracing off)", () => {
    const { res, next } = setup({ span: false });
    expect(res.setHeader).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledOnce();
  });
});

describe("matchedRoute", () => {
  it("joins baseUrl and the route path, ignoring regex routes", () => {
    expect(
      matchedRoute({ baseUrl: "/api", route: { path: "/todos/:id" } })
    ).toBe("/api/todos/:id");
    expect(matchedRoute({ route: { path: ANY_REGEX } })).toBeUndefined();
    expect(matchedRoute({})).toBeUndefined();
  });
});
