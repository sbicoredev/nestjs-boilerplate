import "reflect-metadata";

import {
  type ExecutionContext,
  ForbiddenException,
  Logger,
} from "@nestjs/common";
import { ThrottlerException, ThrottlerGuard } from "@nestjs/throttler";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FailOpenThrottlerGuard } from "./fail-open-throttler.guard.js";

function buildGuard(failOpen: boolean) {
  const guard = new FailOpenThrottlerGuard(
    {} as never,
    {} as never,
    {} as never
  );
  (
    guard as unknown as { ratelimiterConfigs: { failOpen: boolean } }
  ).ratelimiterConfigs = {
    failOpen,
  };
  return guard;
}

describe("FailOpenThrottlerGuard", () => {
  const context = {} as ExecutionContext;
  let parent: ReturnType<typeof vi.spyOn>;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    parent = vi.spyOn(ThrottlerGuard.prototype, "canActivate");
    warn = vi
      .spyOn(Logger.prototype, "warn")
      .mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("passes through when the parent allows the request", async () => {
    parent.mockResolvedValue(true);
    await expect(buildGuard(true).canActivate(context)).resolves.toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });

  it("rethrows a real rate-limit decision (429) even when fail-open", async () => {
    parent.mockRejectedValue(new ThrottlerException());
    await expect(buildGuard(true).canActivate(context)).rejects.toBeInstanceOf(
      ThrottlerException
    );
  });

  it("rethrows any other HttpException untouched", async () => {
    parent.mockRejectedValue(new ForbiddenException());
    await expect(buildGuard(true).canActivate(context)).rejects.toBeInstanceOf(
      ForbiddenException
    );
  });

  it("lets the request through and warns when the store fails (fail-open)", async () => {
    parent.mockRejectedValue(new Error("Redis is down"));
    await expect(buildGuard(true).canActivate(context)).resolves.toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Redis is down"));
  });

  it("rate-limits its own warning to once per interval", async () => {
    parent.mockRejectedValue(new Error("Redis is down"));
    const guard = buildGuard(true);
    await guard.canActivate(context);
    await guard.canActivate(context);
    await guard.canActivate(context);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("propagates the storage error when RATE_LIMIT_FAIL_OPEN=false", async () => {
    parent.mockRejectedValue(new Error("Redis is down"));
    await expect(buildGuard(false).canActivate(context)).rejects.toThrow(
      "Redis is down"
    );
  });
});
