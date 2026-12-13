import "reflect-metadata";

import type { ExecutionContext } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { Reflector } from "@nestjs/core";
import { describe, expect, it } from "vitest";

import { HttpCache } from "~/common/decorators/http-cache.decorator.js";
import type { Configurations } from "~/common/types.js";

import { HttpCacheInterceptor } from "./http-cache.interceptor.js";

class PlainController {
  handler() {
    return "ok";
  }
}

@HttpCache(30)
class CachedController {
  handler() {
    return "ok";
  }
}

class MixedController {
  @HttpCache(5, { varyHeaders: ["Accept-Language"] })
  cached() {
    return "ok";
  }

  uncached() {
    return "ok";
  }
}

function build() {
  const configService = {
    get: () => "nestjs-app",
  } as unknown as ConfigService<Configurations>;
  const interceptor = new HttpCacheInterceptor(
    {} as never,
    new Reflector(),
    configService
  );
  return (
    controller: new () => object,
    method: string,
    request: Record<string, unknown>
  ) => {
    const context = {
      getHandler: () =>
        (controller.prototype as Record<string, () => unknown>)[method],
      getClass: () => controller,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return (
      interceptor as unknown as {
        trackBy: (ctx: ExecutionContext) => string | undefined;
      }
    ).trackBy(context);
  };
}

describe("HttpCacheInterceptor (opt-in)", () => {
  const trackBy = build();
  const get = { method: "GET", originalUrl: "/api/things?page=2" };

  it("caches nothing unless @HttpCache() is present", () => {
    expect(trackBy(PlainController, "handler", get)).toBeUndefined();
    expect(trackBy(MixedController, "uncached", get)).toBeUndefined();
  });

  it("builds the key from prefix + method + url + anonymous marker", () => {
    expect(trackBy(CachedController, "handler", get)).toBe(
      "nestjs-app:http:GET:/api/things?page=2:anon"
    );
  });

  it("keys per user so responses are never shared between users", () => {
    const alice = trackBy(CachedController, "handler", {
      ...get,
      user: { id: "alice" },
    });
    const bob = trackBy(CachedController, "handler", {
      ...get,
      user: { id: "bob" },
    });
    expect(alice).toBe("nestjs-app:http:GET:/api/things?page=2:alice");
    expect(bob).not.toBe(alice);
  });

  it("includes varyHeaders values in the key", () => {
    const en = trackBy(MixedController, "cached", {
      ...get,
      headers: { "accept-language": "en" },
    });
    const fr = trackBy(MixedController, "cached", {
      ...get,
      headers: { "accept-language": "fr" },
    });
    expect(en).toContain("accept-language=en");
    expect(fr).toContain("accept-language=fr");
    expect(en).not.toBe(fr);
  });

  it("never caches non-GET requests, even when decorated", () => {
    expect(
      trackBy(CachedController, "handler", {
        method: "POST",
        originalUrl: "/x",
      })
    ).toBeUndefined();
  });
});
