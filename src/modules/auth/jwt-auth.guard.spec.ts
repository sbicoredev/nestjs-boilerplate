import "reflect-metadata";

import { type ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { describe, expect, it, vi } from "vitest";

import { Public } from "~/common/decorators/public.decorator.js";

import { JwtAuthGuard } from "./jwt-auth.guard.js";

class Controller {
  @Public()
  open() {
    return 1;
  }

  closed() {
    return 1;
  }
}

function setup(
  handler: "open" | "closed",
  headers: Record<string, string>,
  type = "http"
) {
  const request: { headers: Record<string, string>; user?: unknown } = {
    headers,
  };
  const context = {
    getType: () => type,
    getHandler: () => Controller.prototype[handler],
    getClass: () => Controller,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  const tokenService = {
    verifyAccessToken: vi
      .fn()
      .mockResolvedValue({ id: "u1", email: "a@b.c", role: "user" }),
  };
  const guard = new JwtAuthGuard(new Reflector(), tokenService as never);
  return { guard, context, request, tokenService };
}

describe("JwtAuthGuard", () => {
  it("lets @Public() routes through without a token", async () => {
    const { guard, context, tokenService } = setup("open", {});
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(tokenService.verifyAccessToken).not.toHaveBeenCalled();
  });

  it("rejects a protected route with no Authorization header", async () => {
    const { guard, context } = setup("closed", {});
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException
    );
  });

  it("rejects a non-Bearer scheme", async () => {
    const { guard, context } = setup("closed", { authorization: "Basic abc" });
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException
    );
  });

  it("verifies the bearer token and attaches the user to the request", async () => {
    const { guard, context, request, tokenService } = setup("closed", {
      authorization: "Bearer the.jwt.token",
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);

    expect(tokenService.verifyAccessToken).toHaveBeenCalledWith(
      "the.jwt.token"
    );
    expect(request.user).toEqual({ id: "u1", email: "a@b.c", role: "user" });
  });

  it("propagates the failure when the token is invalid", async () => {
    const { guard, context, tokenService } = setup("closed", {
      authorization: "Bearer bad",
    });
    tokenService.verifyAccessToken.mockRejectedValue(
      new UnauthorizedException()
    );
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException
    );
  });

  it.each(["rpc", "ws"])("denies %s contexts", async (type) => {
    const { guard, context, tokenService } = setup("closed", {}, type);
    await expect(guard.canActivate(context)).resolves.toBe(false);
    expect(tokenService.verifyAccessToken).not.toHaveBeenCalled();
  });

  it("denies non-HTTP contexts even on a @Public() handler", async () => {
    const { guard, context } = setup("open", {}, "rpc");
    await expect(guard.canActivate(context)).resolves.toBe(false);
  });
});
