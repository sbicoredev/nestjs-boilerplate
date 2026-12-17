import type { IncomingMessage, ServerResponse } from "node:http";

import { describe, expect, it, vi } from "vitest";

import {
  createMetricsRequestListener,
  isAuthorized,
} from "./metrics-handler.js";

function call(
  options: { token?: string },
  req: { url: string; method?: string; authorization?: string }
) {
  const end = vi.fn();
  const writeHead = vi.fn().mockReturnValue({ end });
  const serve = vi.fn();
  createMetricsRequestListener({ path: "/metrics", serve, ...options })(
    {
      url: req.url,
      method: req.method ?? "GET",
      headers: { authorization: req.authorization },
    } as IncomingMessage,
    { writeHead } as unknown as ServerResponse
  );
  return { writeHead, serve };
}

describe("metrics request listener", () => {
  it("serves GET and HEAD on the configured path (query ignored)", () => {
    expect(call({}, { url: "/metrics?x=1" }).serve).toHaveBeenCalledOnce();
    expect(
      call({}, { url: "/metrics", method: "HEAD" }).serve
    ).toHaveBeenCalledOnce();
  });

  it("answers 404 for any other path and 405 for other methods", () => {
    const other = call({}, { url: "/api" });
    expect(other.writeHead).toHaveBeenCalledWith(404);
    expect(other.serve).not.toHaveBeenCalled();
    expect(
      call({}, { url: "/metrics", method: "POST" }).writeHead
    ).toHaveBeenCalledWith(405, { Allow: "GET, HEAD" });
  });

  it("requires the bearer token when one is configured", () => {
    const token = "0123456789abcdef";
    expect(call({ token }, { url: "/metrics" }).writeHead).toHaveBeenCalledWith(
      401,
      expect.any(Object)
    );
    expect(
      call({ token }, { url: "/metrics", authorization: "Bearer nope" }).serve
    ).not.toHaveBeenCalled();
    expect(
      call({ token }, { url: "/metrics", authorization: `Bearer ${token}` })
        .serve
    ).toHaveBeenCalledOnce();
  });

  it("compares tokens of different lengths without throwing", () => {
    expect(isAuthorized("Bearer a", "a-much-longer-secret-value")).toBe(false);
    expect(isAuthorized(undefined, "secret-secret-secret")).toBe(false);
    expect(isAuthorized("Basic abc", "secret-secret-secret")).toBe(false);
  });
});
