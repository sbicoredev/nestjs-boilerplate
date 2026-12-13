import type { Server } from "node:http";

import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestApp } from "./utils/bootstrap-app.js";

const AUTHORIZATION_HEADER = /authorization/iu;

describe("CORS (e2e)", () => {
  let app: INestApplication<Server>;
  let server: Server;

  beforeAll(async () => {
    // .env.test.local sets APP_CORS_ORIGINS=http://localhost:3000. The
    // config also allows the 127.0.0.1 twin of an http://localhost origin
    // (and nothing else it was not told about, e.g. no `www.` variants).
    app = await createTestApp();
    server = app.getHttpServer();
  });

  afterAll(async () => {
    await app.close();
  });

  it("reflects an allowed origin in Access-Control-Allow-Origin", async () => {
    const res = await request(server)
      .get("/livez")
      .set("Origin", "http://localhost:3000");

    expect(res.headers["access-control-allow-origin"]).toBe(
      "http://localhost:3000"
    );
  });

  it("also allows the 127.0.0.1 twin of a localhost origin", async () => {
    const res = await request(server)
      .get("/livez")
      .set("Origin", "http://127.0.0.1:3000");

    expect(res.headers["access-control-allow-origin"]).toBe(
      "http://127.0.0.1:3000"
    );
  });

  it("does not reflect a disallowed origin", async () => {
    const res = await request(server)
      .get("/livez")
      .set("Origin", "http://evil-attacker.example.com");

    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("does not invent a www. variant of an allowed origin", async () => {
    const res = await request(server)
      .get("/livez")
      .set("Origin", "http://www.localhost:3000");

    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("answers a CORS preflight on a protected route without a token", async () => {
    // Preflights are answered by the CORS middleware, before any guard runs,
    // so the auth guard must not turn them into 401s.
    const res = await request(server)
      .options("/api/todos")
      .set("Origin", "http://localhost:3000")
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "authorization,content-type");

    expect(res.status).toBeLessThan(400);
    expect(res.headers["access-control-allow-origin"]).toBe(
      "http://localhost:3000"
    );
    expect(res.headers["access-control-allow-headers"]).toMatch(
      AUTHORIZATION_HEADER
    );
  });

  it("allows credentials for an allowed origin", async () => {
    const res = await request(server)
      .get("/livez")
      .set("Origin", "http://localhost:3000");

    expect(res.headers["access-control-allow-credentials"]).toBe("true");
  });
});
