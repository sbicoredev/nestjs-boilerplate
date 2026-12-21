import "reflect-metadata";

import { type ExecutionContext, ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "vitest";

import { Roles } from "~/common/decorators/roles.decorator.js";

import { RolesGuard } from "./roles.guard.js";

@Roles("admin")
class AdminController {
  handler() {
    return 1;
  }
}

class MixedController {
  @Roles("user", "admin")
  anyone() {
    return 1;
  }

  plain() {
    return 1;
  }
}

function ctx(
  target: new () => object,
  method: string,
  user?: { role: string },
  type = "http"
) {
  return {
    getType: () => type,
    getHandler: () =>
      (target.prototype as Record<string, () => unknown>)[method],
    getClass: () => target,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe("RolesGuard", () => {
  const guard = new RolesGuard(new Reflector());

  it("allows routes without @Roles() (authentication is enough)", () => {
    expect(
      guard.canActivate(ctx(MixedController, "plain", { role: "user" }))
    ).toBe(true);
  });

  it("allows a user whose role is listed", () => {
    expect(
      guard.canActivate(ctx(AdminController, "handler", { role: "admin" }))
    ).toBe(true);
    expect(
      guard.canActivate(ctx(MixedController, "anyone", { role: "user" }))
    ).toBe(true);
  });

  it("forbids a user whose role is not listed", () => {
    expect(() =>
      guard.canActivate(ctx(AdminController, "handler", { role: "user" }))
    ).toThrow(ForbiddenException);
  });

  it("forbids when there is no authenticated user at all", () => {
    expect(() => guard.canActivate(ctx(AdminController, "handler"))).toThrow(
      ForbiddenException
    );
  });

  it.each(["rpc", "ws"])("denies %s contexts", (type) => {
    expect(
      guard.canActivate(ctx(AdminController, "handler", undefined, type))
    ).toBe(false);
    expect(
      guard.canActivate(ctx(MixedController, "plain", undefined, type))
    ).toBe(false);
  });
});
