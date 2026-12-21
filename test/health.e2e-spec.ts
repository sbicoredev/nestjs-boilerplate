import type { Server } from "node:http";

import type { INestApplication } from "@nestjs/common";
import { MemoryHealthIndicator } from "@nestjs/terminus";
import request from "supertest";
import { DataSource } from "typeorm";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { createTestApp } from "./utils/bootstrap-app.js";

describe("HealthController (e2e)", () => {
  let app: INestApplication<Server>;
  let server: Server;

  beforeAll(async () => {
    // MemoryHealthIndicator is overridden to always report "up" so this suite
    // tests what it claims to test (Postgres / Redis reachability) without
    // being conflated with real heap pressure on the test runner.
    app = await createTestApp((builder) =>
      builder.overrideProvider(MemoryHealthIndicator).useValue({
        checkHeap: (key: string) => ({ [key]: { status: "up" } }),
        checkRSS: (key: string) => ({ [key]: { status: "up" } }),
      })
    );
    server = app.getHttpServer();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  describe("probe routes live at the root, not under the /api prefix", () => {
    it("serves /livez, /readyz and /health without a token", async () => {
      await request(server).get("/livez").expect(200);
      await request(server).get("/readyz").expect(200);
      await request(server).get("/health").expect(200);
    });

    it("does not serve them under /api", async () => {
      await request(server).get("/api/livez").expect(404);
      await request(server).get("/api/readyz").expect(404);
      await request(server).get("/api/health").expect(404);
    });
  });

  describe("GET /health", () => {
    it("returns 200 with every indicator up", async () => {
      const res = await request(server).get("/health").expect(200);

      expect(res.body).toEqual({
        status: "ok",
        checks: {
          memory_heap: expect.objectContaining({ status: "up" }),
          memory_rss: expect.objectContaining({ status: "up" }),
          database: expect.objectContaining({ status: "up" }),
          "redis-ratelimit": expect.objectContaining({ status: "up" }),
          "queue-email": {
            status: "up",
            waiting: expect.any(Number),
            active: expect.any(Number),
            delayed: expect.any(Number),
            failed: expect.any(Number),
          },
        },
      });
    });
  });

  describe("when the database is down", () => {
    // Terminus indicators do not throw when a dependency is down: they
    // *return* `{ <key>: { status: "down" } }`, and the executor re-throws
    // anything that actually rejects (that would be a bug, i.e. a 500). So
    // the realistic way to take a dependency down is to make the underlying
    // call fail and let the real TypeOrmHealthIndicator report it.
    function breakDatabase() {
      vi.spyOn(app.get(DataSource), "query").mockRejectedValue(
        new Error("connection refused")
      );
    }

    it("GET /health returns 503 Problem Details with the per-indicator `checks`", async () => {
      breakDatabase();

      const res = await request(server).get("/health").expect(503);

      expect(res.headers["content-type"]).toContain("application/problem+json");
      expect(res.body).toEqual(
        expect.objectContaining({
          status: 503,
          title: "Service Unavailable",
          code: "INTERNAL_ERROR",
          instance: "/health",
          checks: expect.objectContaining({
            database: expect.objectContaining({ status: "down" }),
            "redis-ratelimit": expect.objectContaining({ status: "up" }),
          }),
        })
      );
    });

    it("GET /readyz returns 503 too (the database is what readiness is about)", async () => {
      breakDatabase();

      const res = await request(server).get("/readyz").expect(503);

      expect(res.body.checks.database.status).toBe("down");
    });

    it("GET /livez stays 200: a dependency outage must not restart the pod", async () => {
      breakDatabase();

      const res = await request(server).get("/livez").expect(200);

      expect(res.body).toEqual({ status: "ok" });
    });

    it("recovers as soon as the database is back", async () => {
      breakDatabase();
      await request(server).get("/readyz").expect(503);

      vi.restoreAllMocks();

      await request(server).get("/readyz").expect(200);
    });
  });

  describe("GET /readyz", () => {
    it("returns 200 with status ok when the database is reachable", async () => {
      const res = await request(server).get("/readyz").expect(200);

      expect(res.body).toEqual(expect.objectContaining({ status: "ok" }));
    });
  });

  describe("GET /livez", () => {
    it("returns a static ok status without checking any dependency", async () => {
      const res = await request(server).get("/livez").expect(200);

      expect(res.body).toEqual({ status: "ok" });
    });
  });
});
