import { randomUUID } from "node:crypto";
import type { Server } from "node:http";

import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  authed,
  createAdmin,
  loginUser,
  purgeTestUsers,
  registerAndLogin,
  registerUser,
  SECRET_LEAK,
  TEST_PASSWORD,
  type TestUser,
} from "./utils/auth-helpers.js";
import { createTestApp } from "./utils/bootstrap-app.js";

describe("UsersController (e2e)", () => {
  let app: INestApplication<Server>;
  let admin: TestUser;
  let user: TestUser;

  const asAdmin = () => authed(app, admin.accessToken);

  beforeAll(async () => {
    app = await createTestApp();
    admin = await createAdmin(app);
    user = await registerAndLogin(app);
  });

  afterAll(async () => {
    await purgeTestUsers(app);
    await app.close();
  });

  describe("access control", () => {
    it.each([
      ["GET", "/api/users"],
      ["GET", `/api/users/${randomUUID()}`],
      ["DELETE", `/api/users/${randomUUID()}`],
    ])("%s %s without a token is 401", async (method, path) => {
      const res = await request(app.getHttpServer())[
        method.toLowerCase() as "get" | "delete"
      ](path);

      expect(res.status).toBe(401);
    });

    it.each([
      ["GET", "/api/users"],
      ["GET", `/api/users/${randomUUID()}`],
      ["DELETE", `/api/users/${randomUUID()}`],
    ])("%s %s as a plain user is 403 auth.forbidden", async (method, path) => {
      const client = authed(app, user.accessToken);
      const res = await client[method.toLowerCase() as "get" | "delete"](path);

      expect(res.status).toBe(403);
      expect(res.body.code).toBe("auth.forbidden");
    });
  });

  describe("GET /api/users", () => {
    it("lists users in the paginated envelope, without secrets", async () => {
      const res = await asAdmin().get("/api/users?limit=100").expect(200);

      expect(res.body.meta).toEqual({
        page: 1,
        limit: 100,
        total: expect.any(Number),
        totalPages: expect.any(Number),
      });
      const ids = res.body.data.map((entry: { id: string }) => entry.id);
      expect(ids).toEqual(expect.arrayContaining([admin.id, user.id]));
      expect(JSON.stringify(res.body)).not.toMatch(SECRET_LEAK);
    });

    it("pages and sorts", async () => {
      const page1 = await asAdmin()
        .get("/api/users?limit=1&page=1&sort=email&order=asc")
        .expect(200);
      const page2 = await asAdmin()
        .get("/api/users?limit=1&page=2&sort=email&order=asc")
        .expect(200);

      expect(page1.body.data).toHaveLength(1);
      expect(page2.body.data).toHaveLength(1);
      expect(page1.body.data[0].email < page2.body.data[0].email).toBe(true);
      expect(page1.body.meta.total).toBeGreaterThanOrEqual(2);
    });

    it.each([
      ["a sort field that is not allowed (passwordHash)", "sort=passwordHash"],
      ["a limit above the maximum", "limit=101"],
    ])("rejects %s with a 422", async (_label, query) => {
      const res = await asAdmin().get(`/api/users?${query}`).expect(422);

      expect(res.body.code).toBe("VALIDATION_ERROR");
    });
  });

  describe("GET /api/users/:id", () => {
    it("returns a user", async () => {
      const res = await asAdmin().get(`/api/users/${user.id}`).expect(200);

      expect(res.body).toEqual(
        expect.objectContaining({ id: user.id, email: user.email })
      );
    });

    it("answers 404 users.not_found for an unknown id and 400 for a non-UUID", async () => {
      const res = await asAdmin().get(`/api/users/${randomUUID()}`).expect(404);
      expect(res.body.code).toBe("users.not_found");

      await asAdmin().get("/api/users/not-a-uuid").expect(400);
    });
  });

  describe("DELETE /api/users/:id", () => {
    it("soft-deletes the user: gone from reads and login, row kept, address reusable", async () => {
      const victim = await registerUser(app);

      const deleted = await asAdmin()
        .delete(`/api/users/${victim.id}`)
        .expect(200);
      expect(deleted.body.id).toBe(victim.id);

      await asAdmin().get(`/api/users/${victim.id}`).expect(404);
      await request(app.getHttpServer())
        .post("/api/auth/login")
        .send({ email: victim.email, password: TEST_PASSWORD })
        .expect(401);

      // the partial unique index frees the address of a soft-deleted account
      const again = await registerUser(app, { email: victim.email });
      expect(again.id).not.toBe(victim.id);
      await loginUser(app, victim.email);
    });

    it("refuses to delete yourself", async () => {
      const res = await asAdmin().delete(`/api/users/${admin.id}`).expect(400);

      expect(res.body.code).toBe("users.cannot_delete_self");
      await asAdmin().get(`/api/users/${admin.id}`).expect(200);
    });

    it("answers 404 for an unknown or already deleted user", async () => {
      await asAdmin().delete(`/api/users/${randomUUID()}`).expect(404);

      const victim = await registerUser(app);
      await asAdmin().delete(`/api/users/${victim.id}`).expect(200);
      await asAdmin().delete(`/api/users/${victim.id}`).expect(404);
    });
  });
});
