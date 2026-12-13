import { randomUUID } from "node:crypto";
import type { Server } from "node:http";

import { Controller, Get, type INestApplication } from "@nestjs/common";
import { Exclude } from "class-transformer";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { CurrentUser } from "../src/common/decorators/current-user.decorator.js";
import { HttpCache } from "../src/common/decorators/http-cache.decorator.js";
import type { AuthenticatedUser } from "../src/common/types.js";
import {
  authed,
  purgeTestUsers,
  registerAndLogin,
  type TestUser,
} from "./utils/auth-helpers.js";
import { createTestApp } from "./utils/bootstrap-app.js";

/** A class instance, as real handlers return: the serializer acts on it. */
class ProbeResponse {
  visible = "yes";
  /** Must never reach the wire, cached or not. */
  @Exclude()
  secret = "never-on-the-wire";
  calls: number;
  forUser: string;
  language?: string;
}

/** Exists only in this test: no production route opts into @HttpCache yet. */
@Controller("test-cache")
class CacheProbeController {
  private calls = 0;

  @Get("cached")
  @HttpCache(30)
  cached(@CurrentUser() user: AuthenticatedUser) {
    return this.build(user.id);
  }

  @Get("uncached")
  uncached(@CurrentUser() user: AuthenticatedUser) {
    return this.build(user.id);
  }

  @Get("vary")
  @HttpCache(30, { varyHeaders: ["Accept-Language"] })
  vary(@CurrentUser() user: AuthenticatedUser) {
    return this.build(user.id);
  }

  private build(userId: string): ProbeResponse {
    this.calls += 1;
    return Object.assign(new ProbeResponse(), {
      calls: this.calls,
      forUser: userId,
    });
  }
}

/**
 * @HttpCache() is opt-in and sits outside ClassSerializerInterceptor, so a
 * cached body must already be serialised (no @Exclude()d field), and must be
 * cached per user and per varyHeaders value.
 */
describe("HttpCache + ClassSerializerInterceptor (e2e)", () => {
  let app: INestApplication<Server>;
  let alice: TestUser;
  let bob: TestUser;

  // the URL is part of the cache key: a fresh one per test avoids leftovers
  // from earlier runs (entries live in Redis for 30 s)
  const url = (path: string) => `/api/test-cache/${path}?run=${randomUUID()}`;

  beforeAll(async () => {
    app = await createTestApp((builder) => builder, {
      controllers: [CacheProbeController],
    });
    alice = await registerAndLogin(app);
    bob = await registerAndLogin(app);
  });

  afterAll(async () => {
    await purgeTestUsers(app);
    await app.close();
  });

  it("serialises responses (@Exclude is honoured)", async () => {
    const res = await authed(app, alice.accessToken)
      .get(url("uncached"))
      .expect(200);

    expect(res.body.visible).toBe("yes");
    expect(res.body).not.toHaveProperty("secret");
  });

  it("does not cache routes that did not opt in", async () => {
    const target = url("uncached");
    const first = await authed(app, alice.accessToken).get(target);
    const second = await authed(app, alice.accessToken).get(target);

    expect(second.body.calls).toBe(first.body.calls + 1);
  });

  it("caches an opted-in route, and the cached body is the serialised one", async () => {
    const target = url("cached");
    const first = await authed(app, alice.accessToken).get(target).expect(200);
    const second = await authed(app, alice.accessToken).get(target).expect(200);

    expect(second.body.calls).toBe(first.body.calls);
    expect(second.body).toEqual(first.body);
    expect(second.body).not.toHaveProperty("secret");
  });

  it("never shares a cached response between users", async () => {
    const target = url("cached");
    const forAlice = await authed(app, alice.accessToken).get(target);
    const forBob = await authed(app, bob.accessToken).get(target);

    expect(forAlice.body.forUser).toBe(alice.id);
    expect(forBob.body.forUser).toBe(bob.id);
    expect(forBob.body.calls).toBe(forAlice.body.calls + 1);
  });

  it("keeps separate entries per varyHeaders value", async () => {
    const target = url("vary");
    const get = (language: string) =>
      authed(app, alice.accessToken)
        .get(target)
        .set("Accept-Language", language);

    const en1 = await get("en");
    const fr = await get("fr");
    const en2 = await get("en");

    expect(fr.body.calls).toBe(en1.body.calls + 1);
    expect(en2.body.calls).toBe(en1.body.calls);
  });

  it("is still protected by authentication: no token, no cached body", async () => {
    const target = url("cached");
    await authed(app, alice.accessToken).get(target).expect(200);

    const res = await request(app.getHttpServer()).get(target);

    expect(res.status).toBe(401);
  });
});
