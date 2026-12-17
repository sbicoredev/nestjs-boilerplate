import { describe, expect, it } from "vitest";

import { pathOnly, sanitizeQuery, sanitizeUrl } from "./sanitize-url.js";

describe("sanitizeUrl", () => {
  it("masks sensitive parameter values and keeps the rest", () => {
    expect(sanitizeUrl("/api/x?token=abc&page=2&Refresh_Token=zzz")).toBe(
      "/api/x?token=[Redacted]&page=2&Refresh_Token=[Redacted]"
    );
  });

  it("handles encoded names, valueless parameters and fragments", () => {
    expect(sanitizeUrl("/a?%74oken=1&flag&code=9#frag")).toBe(
      "/a?%74oken=[Redacted]&flag&code=[Redacted]#frag"
    );
  });

  it("returns URLs without a query string unchanged", () => {
    expect(sanitizeUrl("/api/todos/1")).toBe("/api/todos/1");
    expect(sanitizeUrl(undefined)).toBe("");
  });

  it("does not throw on malformed percent-encoding", () => {
    expect(sanitizeUrl("/a?%E0%A4%A=1&token=1")).toBe(
      "/a?%E0%A4%A=1&token=[Redacted]"
    );
  });
});

describe("sanitizeQuery / pathOnly", () => {
  it("masks parsed query objects", () => {
    expect(sanitizeQuery({ token: "s", page: "1" })).toEqual({
      token: "[Redacted]",
      page: "1",
    });
    expect(sanitizeQuery(undefined)).toBeUndefined();
  });

  it("drops the query string", () => {
    expect(pathOnly("/a/b?token=1")).toBe("/a/b");
    expect(pathOnly(undefined)).toBe("");
  });
});
