import type { ClsService } from "nestjs-cls";
import { describe, expect, it, vi } from "vitest";

import { HttpContext } from "./http-context.js";

describe("HttpContext", () => {
  it("returns the request id held by the CLS context", () => {
    const cls = { getId: vi.fn().mockReturnValue("req-123") };

    expect(new HttpContext(cls as unknown as ClsService).getRequestId()).toBe(
      "req-123"
    );
  });

  it("returns undefined outside a request (e.g. probe routes)", () => {
    const cls = { getId: vi.fn().mockReturnValue(undefined) };

    expect(
      new HttpContext(cls as unknown as ClsService).getRequestId()
    ).toBeUndefined();
  });
});
