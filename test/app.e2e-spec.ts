import type { Server } from "node:http";

import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestApp } from "./utils/bootstrap-app.js";

describe("AppController (e2e)", () => {
  let app: INestApplication<Server>;
  let server: Server;

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
  });

  afterAll(async () => {
    await app.close();
  });

  it("GET /api is public and returns the translated Ok message and a request id", async () => {
    const res = await request(server).get("/api").expect(200);

    expect(res.body).toEqual(
      expect.objectContaining({
        message: "Ok!",
        requestId: expect.any(String),
      })
    );
  });

  it("echoes back a caller-supplied x-request-id header", async () => {
    const res = await request(server)
      .get("/api")
      .set("x-request-id", "018f0000-0000-7000-8000-000000000000")
      .expect(200);

    expect(res.body.requestId).toBe("018f0000-0000-7000-8000-000000000000");
  });

  it("answers an unknown route with a 404 Problem Details response", async () => {
    // Routes are protected by default, but a route that does not exist is
    // still a 404 (not a 401): there is no handler to authenticate against.
    const res = await request(server).get("/api/does-not-exist").expect(404);

    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(res.body).toEqual(
      expect.objectContaining({
        status: 404,
        title: "Not Found",
        instance: "/api/does-not-exist",
      })
    );
  });

  it("protects routes by default: no token means 401 Problem Details", async () => {
    const res = await request(server).get("/api/todos").expect(401);

    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(res.body).toEqual(
      expect.objectContaining({
        status: 401,
        code: "auth.missing_token",
        type: "urn:problem:auth:missing-token",
      })
    );
  });

  it("sends the strict API security headers (CSP denies everything)", async () => {
    const res = await request(server).get("/api").expect(200);

    expect(res.headers["content-security-policy"]).toContain(
      "default-src 'none'"
    );
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("does not mount the API docs outside development", async () => {
    // NODE_ENV=test: configureApp() mounts the docs only in development.
    await request(server).get("/docs").expect(404);
  });
});
