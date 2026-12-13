import { randomInt } from "node:crypto";
import type { Server } from "node:http";

import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sequentially } from "./utils/auth-helpers.js";
import { createTestApp } from "./utils/bootstrap-app.js";

/**
 * This suite sets its own tight limits through process.env before compiling
 * its own app instance (the shared `.env.test.local` switches rate limiting
 * off so the rest of the e2e suite is never throttled). The values are
 * restored in afterAll so they cannot leak into another file.
 *
 * Throttler counters live in Redis, keyed by (client IP, route). Every test
 * therefore pins its requests to its own random fake client IP via
 * X-Forwarded-For (honoured because APP_TRUST_PROXY=loopback and supertest
 * connects from loopback). A random IP per call also means that re-running
 * the suite within a block window never meets a counter left by a previous
 * run, and that no other e2e file can collide with these counters.
 */
describe("Rate limiting (e2e)", () => {
  const LIMIT = 3;
  const AUTH_LIMIT = 10; // @Throttle() on the auth endpoints, see auth.controller.ts

  let app: INestApplication<Server>;
  let server: Server;
  const originalEnv = {
    RATE_LIMIT_ENABLED: process.env.RATE_LIMIT_ENABLED,
    RATE_LIMIT_MAX: process.env.RATE_LIMIT_MAX,
    RATE_LIMIT_TTL: process.env.RATE_LIMIT_TTL,
    RATE_LIMIT_BLOCK_DURATION: process.env.RATE_LIMIT_BLOCK_DURATION,
  };

  function randomClientIp(): string {
    return `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
  }

  beforeAll(async () => {
    process.env.RATE_LIMIT_ENABLED = "true";
    process.env.RATE_LIMIT_MAX = String(LIMIT);
    process.env.RATE_LIMIT_TTL = "10";
    process.env.RATE_LIMIT_BLOCK_DURATION = "10";

    app = await createTestApp();
    server = app.getHttpServer();
  });

  afterAll(async () => {
    await app.close();

    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  it("allows requests up to the limit, then answers 429 Problem Details with Retry-After", async () => {
    const ip = randomClientIp();
    const get = () => request(server).get("/api").set("X-Forwarded-For", ip);

    const statuses = await sequentially(
      LIMIT,
      async () => (await get()).status
    );
    expect(statuses).toEqual([200, 200, 200]);

    const blocked = await get();
    expect(blocked.status).toBe(429);
    expect(blocked.headers["content-type"]).toContain(
      "application/problem+json"
    );
    expect(blocked.headers["retry-after"]).toBeDefined();
    expect(blocked.body).toEqual(expect.objectContaining({ status: 429 }));
  });

  it("reports the limit in standard rate-limit headers", async () => {
    const res = await request(server)
      .get("/api")
      .set("X-Forwarded-For", randomClientIp())
      .expect(200);

    expect(res.headers["x-ratelimit-limit"]).toBe(String(LIMIT));
    expect(res.headers["x-ratelimit-remaining"]).toBe(String(LIMIT - 1));
  });

  it("counts per client: one blocked IP does not affect another", async () => {
    const noisy = randomClientIp();
    const quiet = randomClientIp();

    await sequentially(LIMIT + 1, () =>
      request(server).get("/api").set("X-Forwarded-For", noisy)
    );
    await request(server).get("/api").set("X-Forwarded-For", noisy).expect(429);

    await request(server).get("/api").set("X-Forwarded-For", quiet).expect(200);
  });

  it("throttles before it authenticates (the throttler guard runs first)", async () => {
    // /api/todos needs a token, so these are 401s. If JwtAuthGuard ran first
    // an unauthenticated flood would never be counted and never reach 429.
    const ip = randomClientIp();
    const get = () =>
      request(server).get("/api/todos").set("X-Forwarded-For", ip);

    const statuses = await sequentially(
      LIMIT,
      async () => (await get()).status
    );
    expect(statuses).toEqual([401, 401, 401]);

    await get().expect(429);
  });

  it("applies the much stricter per-route limit on credential endpoints", async () => {
    const ip = randomClientIp();
    const login = () =>
      request(server)
        .post("/api/auth/login")
        .set("X-Forwarded-For", ip)
        .send({ email: "nobody@example.test", password: "wrong-password" });

    // Beyond the global limit of 3, still answered (401), because
    // @Throttle() on the auth routes sets their own limit of 10 ...
    const statuses = await sequentially(
      AUTH_LIMIT,
      async () => (await login()).status
    );
    expect(statuses).toEqual(new Array(AUTH_LIMIT).fill(401));

    // ... and the next one is the 429.
    await login().expect(429);
  });

  it("never throttles the probe routes", async () => {
    const ip = randomClientIp();

    const statuses = await sequentially(
      LIMIT * 3,
      async () =>
        (await request(server).get("/livez").set("X-Forwarded-For", ip)).status
    );

    expect(statuses.every((status) => status === 200)).toBe(true);
  });
});
