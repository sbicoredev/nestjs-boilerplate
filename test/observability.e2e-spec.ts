import type { Server } from "node:http";

import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestApp } from "./utils/bootstrap-app.js";

const UUID_V7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

describe("Observability contract (e2e)", () => {
  let app: INestApplication<Server>;
  let server: Server;

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
  });

  afterAll(async () => {
    await app.close();
  });

  it("generates a request id and uses it as the correlation id at the origin", async () => {
    const res = await request(server).get("/api").expect(200);

    expect(res.headers["x-request-id"]).toMatch(UUID_V7);
    expect(res.headers["x-correlation-id"]).toBe(res.headers["x-request-id"]);
  });

  it("echoes a caller-supplied request id and correlation id", async () => {
    const res = await request(server)
      .get("/api")
      .set("x-request-id", "req-abc12345")
      .set("x-correlation-id", "order-flow-0001")
      .expect(200);

    expect(res.headers["x-request-id"]).toBe("req-abc12345");
    expect(res.headers["x-correlation-id"]).toBe("order-flow-0001");
    expect(res.body.requestId).toBe("req-abc12345");
  });

  it("replaces unsafe inbound ids instead of reflecting them", async () => {
    const res = await request(server)
      .get("/api")
      .set("x-request-id", "<script>alert(1)</script>")
      .set("x-correlation-id", "bad id with spaces")
      .expect(200);

    expect(res.headers["x-request-id"]).toMatch(UUID_V7);
    expect(res.headers["x-correlation-id"]).toBe(res.headers["x-request-id"]);
  });

  it("puts request and correlation ids in Problem Details errors", async () => {
    const res = await request(server)
      .get("/api/does-not-exist")
      .set("x-correlation-id", "flow-12345678")
      .expect(404);

    expect(res.body.requestId).toBe(res.headers["x-request-id"]);
    expect(res.body.correlationId).toBe("flow-12345678");
  });

  it("exposes the observability headers to browsers via CORS", async () => {
    const res = await request(server)
      .get("/api")
      .set("origin", "http://localhost:3000")
      .expect(200);

    const exposed = String(
      res.headers["access-control-expose-headers"]
    ).toLowerCase();
    expect(exposed).toContain("x-request-id");
    expect(exposed).toContain("x-correlation-id");
  });
});
