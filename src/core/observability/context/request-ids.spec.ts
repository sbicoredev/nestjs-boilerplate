import { describe, expect, it } from "vitest";

import { resolveRequestIds, sanitizeInboundId } from "./request-ids.js";

const UUID_V7_PREFIX = /^[0-9a-f]{8}-[0-9a-f]{4}-7/u;

const request = (headers: Record<string, string | string[]> = {}) => ({
  headers,
  id: undefined as unknown,
});

describe("sanitizeInboundId", () => {
  it.each([
    "018f0000-0000-7000-8000-000000000000", // uuid
    "01ARZ3NDEKTSV4RRFFQ69G5FAV", // ulid
    "d41d8cd98f00b204e9800998ecf8427e", // nginx $request_id
    "order-flow:0001.a",
  ])("accepts %s", (id) => {
    expect(sanitizeInboundId(id)).toBe(id);
  });

  it.each([
    "short",
    "has space in it",
    "<script>alert(1)</script>",
    'quote"injection-1234',
    "line\nbreak-1234567",
    "-starts-with-dash-1234",
    "a".repeat(129),
    "",
    undefined,
    42,
  ])("rejects %j", (id) => {
    expect(sanitizeInboundId(id)).toBeUndefined();
  });

  it("uses the first value of a repeated header", () => {
    expect(sanitizeInboundId(["abcdefgh12", "other-value-1"])).toBe(
      "abcdefgh12"
    );
  });
});

describe("resolveRequestIds", () => {
  it("keeps a safe caller-supplied request id and correlation id", () => {
    const req = request({
      "x-request-id": "req-abcdef12",
      "x-correlation-id": "flow-1234567",
    });
    expect(resolveRequestIds(req)).toEqual({
      requestId: "req-abcdef12",
      correlationId: "flow-1234567",
    });
  });

  it("generates a request id and makes it the correlation id at the origin", () => {
    const { requestId, correlationId } = resolveRequestIds(request());
    expect(requestId).toMatch(UUID_V7_PREFIX);
    expect(correlationId).toBe(requestId);
  });

  it("replaces unsafe ids instead of trusting them", () => {
    const { requestId, correlationId } = resolveRequestIds(
      request({ "x-request-id": "bad id", "x-correlation-id": "<x>" })
    );
    expect(requestId).not.toBe("bad id");
    expect(correlationId).toBe(requestId);
  });

  it("is memoised per request and mirrors the ids onto the request", () => {
    const req = request();
    const first = resolveRequestIds(req);
    expect(resolveRequestIds(req)).toBe(first);
    expect(req.id).toBe(first.requestId);
    expect(req.headers["x-request-id"]).toBe(first.requestId);
    expect(req.headers["x-correlation-id"]).toBe(first.correlationId);
  });
});
