import { randomUUID } from "node:crypto";
import type { Server } from "node:http";

import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { DataSource } from "typeorm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  authed,
  purgeTestUsers,
  registerAndLogin,
  sequentially,
  type TestUser,
} from "./utils/auth-helpers.js";
import { createTestApp } from "./utils/bootstrap-app.js";

const UUID_REGEX = /^[0-9a-f-]{36}$/iu;

/**
 * The `todo` module is the reference CRUD module new feature modules are
 * built from (see docs/guides/adding-a-feature-module.md), so this suite doubles as
 * documentation of the contract: authentication, per-owner isolation,
 * pagination, the Problem Details error shape and detail-cache invalidation.
 */
describe("TodoController (e2e)", () => {
  let app: INestApplication<Server>;
  let server: Server;
  let alice: TestUser;
  let bob: TestUser;

  const asAlice = () => authed(app, alice.accessToken);
  const asBob = () => authed(app, bob.accessToken);

  async function createTodo(user: TestUser, title: string) {
    const res = await authed(app, user.accessToken)
      .post("/api/todos")
      .send({ title })
      .expect(201);
    return res.body as {
      id: string;
      title: string;
      isCompleted: boolean;
      createdAt: string;
      updatedAt: string;
    };
  }

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    alice = await registerAndLogin(app, { name: "Alice" });
    bob = await registerAndLogin(app, { name: "Bob" });
  });

  afterAll(async () => {
    await purgeTestUsers(app);
    await app.close();
  });

  describe("authentication", () => {
    it.each([
      ["GET", "/api/todos"],
      ["POST", "/api/todos"],
      ["GET", `/api/todos/${randomUUID()}`],
      ["PATCH", `/api/todos/${randomUUID()}`],
      ["DELETE", `/api/todos/${randomUUID()}`],
    ])("%s %s without a token is a 401", async (method, path) => {
      const res =
        await request(server)[
          method.toLowerCase() as "get" | "post" | "patch" | "delete"
        ](path);

      expect(res.status).toBe(401);
      expect(res.body.code).toBe("auth.missing_token");
    });

    it("rejects a malformed bearer token with auth.invalid_token", async () => {
      const res = await request(server)
        .get("/api/todos")
        .set("Authorization", "Bearer not-a-jwt")
        .expect(401);

      expect(res.body.code).toBe("auth.invalid_token");
    });
  });

  describe("POST /api/todos", () => {
    it("creates a todo for the caller and returns 201 with the public shape", async () => {
      const res = await asAlice()
        .post("/api/todos")
        .send({ title: "Write e2e tests" })
        .expect(201);

      expect(res.body).toEqual({
        id: expect.stringMatching(UUID_REGEX),
        title: "Write e2e tests",
        isCompleted: false,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });
      // internals never leak
      expect(res.body).not.toHaveProperty("ownerId");
      expect(res.body).not.toHaveProperty("deletedAt");
    });

    it("trims a whitespace-padded title before validating and persisting", async () => {
      const res = await asAlice()
        .post("/api/todos")
        .send({ title: "  Trimmed title  " })
        .expect(201);

      expect(res.body.title).toBe("Trimmed title");
    });

    it("returns a 422 Problem Details response for a blank title", async () => {
      const res = await asAlice()
        .post("/api/todos")
        .send({ title: "   " })
        .expect(422);

      expect(res.headers["content-type"]).toContain("application/problem+json");
      expect(res.body).toEqual(
        expect.objectContaining({
          type: "about:blank",
          title: "Validation Failed",
          status: 422,
          code: "VALIDATION_ERROR",
          instance: "/api/todos",
        })
      );
      expect(res.body.errors).toBeDefined();
    });

    it("returns a 422 for an unknown field (whitelist policy)", async () => {
      const res = await asAlice()
        .post("/api/todos")
        .send({ title: "Valid title", ownerId: randomUUID() })
        .expect(422);

      expect(res.body.code).toBe("VALIDATION_ERROR");
    });
  });

  describe("GET /api/todos/:id", () => {
    it("returns the todo to its owner", async () => {
      const created = await createTodo(alice, "Fetch me");

      const res = await asAlice().get(`/api/todos/${created.id}`).expect(200);

      expect(res.body).toEqual(
        expect.objectContaining({ id: created.id, title: "Fetch me" })
      );
    });

    it("returns a 404 Problem Details response with todo.not_found for a missing id", async () => {
      const missingId = randomUUID();

      const res = await asAlice().get(`/api/todos/${missingId}`).expect(404);

      expect(res.headers["content-type"]).toContain("application/problem+json");
      expect(res.body).toEqual(
        expect.objectContaining({
          type: "urn:problem:todo:not-found",
          title: "Not Found",
          status: 404,
          code: "todo.not_found",
          instance: `/api/todos/${missingId}`,
        })
      );
    });

    it("returns a 400 for a non-UUID id (ParseUUIDPipe)", async () => {
      const res = await asAlice().get("/api/todos/not-a-uuid").expect(400);

      expect(res.body.status).toBe(400);
    });
  });

  describe("per-user isolation", () => {
    it("treats someone else's todo exactly like a missing one", async () => {
      const aliceTodo = await createTodo(alice, "Alice's secret");

      const responses = await Promise.all([
        asBob().get(`/api/todos/${aliceTodo.id}`),
        asBob().patch(`/api/todos/${aliceTodo.id}`).send({ title: "pwned" }),
        asBob().delete(`/api/todos/${aliceTodo.id}`),
      ]);
      for (const res of responses) {
        expect(res.status).toBe(404);
        expect(res.body.code).toBe("todo.not_found");
      }

      // ... and nothing happened to it
      const res = await asAlice().get(`/api/todos/${aliceTodo.id}`).expect(200);
      expect(res.body.title).toBe("Alice's secret");
    });

    it("lists only the caller's todos", async () => {
      const aliceTodo = await createTodo(alice, "Only for Alice");
      const bobTodo = await createTodo(bob, "Only for Bob");

      const aliceList = await asAlice().get("/api/todos?limit=100").expect(200);
      const bobList = await asBob().get("/api/todos?limit=100").expect(200);

      const aliceIds = aliceList.body.data.map(
        (todo: { id: string }) => todo.id
      );
      const bobIds = bobList.body.data.map((todo: { id: string }) => todo.id);
      expect(aliceIds).toContain(aliceTodo.id);
      expect(aliceIds).not.toContain(bobTodo.id);
      expect(bobIds).toContain(bobTodo.id);
      expect(bobIds).not.toContain(aliceTodo.id);
    });
  });

  describe("PATCH /api/todos/:id", () => {
    it("updates the given fields", async () => {
      const created = await createTodo(alice, "Before update");

      const res = await asAlice()
        .patch(`/api/todos/${created.id}`)
        .send({ title: "After update", isCompleted: true })
        .expect(200);

      expect(res.body).toEqual(
        expect.objectContaining({
          id: created.id,
          title: "After update",
          isCompleted: true,
        })
      );
    });

    it("updates a single field and leaves the others alone", async () => {
      const created = await createTodo(alice, "Keep my title");

      const res = await asAlice()
        .patch(`/api/todos/${created.id}`)
        .send({ isCompleted: true })
        .expect(200);

      expect(res.body.title).toBe("Keep my title");
      expect(res.body.isCompleted).toBe(true);
    });

    it("treats an empty body as a no-op: 200 with the unchanged todo, not a 500", async () => {
      const created = await createTodo(alice, "Leave me as I am");

      const res = await asAlice()
        .patch(`/api/todos/${created.id}`)
        .send({})
        .expect(200);

      expect(res.body).toEqual(
        expect.objectContaining({
          id: created.id,
          title: "Leave me as I am",
          isCompleted: false,
        })
      );
      // nothing was written, so the row's updatedAt did not move either
      expect(res.body.updatedAt).toBe(created.updatedAt);
    });

    it("returns a 422 for a blank title or an unknown field", async () => {
      const created = await createTodo(alice, "Validate me");

      await asAlice()
        .patch(`/api/todos/${created.id}`)
        .send({ title: "   " })
        .expect(422);
      await asAlice()
        .patch(`/api/todos/${created.id}`)
        .send({ nope: true })
        .expect(422);
    });

    it("returns a 404 Problem Details response when updating a missing id", async () => {
      const res = await asAlice()
        .patch(`/api/todos/${randomUUID()}`)
        .send({ title: "Doesn't matter" })
        .expect(404);

      expect(res.body.code).toBe("todo.not_found");
    });
  });

  describe("detail cache", () => {
    it("returns the same body on a cache miss and on a cache hit, dates included", async () => {
      const created = await createTodo(alice, "Same either way");

      const miss = await asAlice().get(`/api/todos/${created.id}`).expect(200);
      const hit = await asAlice().get(`/api/todos/${created.id}`).expect(200);

      expect(hit.body).toEqual(miss.body);
      expect(miss.body.createdAt).toBe(created.createdAt);
    });

    it("serves the detail from cache until a write through the API invalidates it", async () => {
      const created = await createTodo(alice, "Cached title");
      const db = app.get(DataSource);

      // populate the cache
      await asAlice().get(`/api/todos/${created.id}`).expect(200);

      // change the row behind the application's back: still the cached value
      await db.query("UPDATE todos SET title = $1 WHERE id = $2", [
        "Changed in the database",
        created.id,
      ]);
      const stale = await asAlice().get(`/api/todos/${created.id}`).expect(200);
      expect(stale.body.title).toBe("Cached title");

      // a write through the API invalidates the entry; the next read is fresh
      await asAlice()
        .patch(`/api/todos/${created.id}`)
        .send({ isCompleted: true })
        .expect(200);
      const fresh = await asAlice().get(`/api/todos/${created.id}`).expect(200);
      expect(fresh.body.title).toBe("Changed in the database");
      expect(fresh.body.isCompleted).toBe(true);
    });
  });

  describe("DELETE /api/todos/:id", () => {
    it("soft-deletes and returns the todo; afterwards it is gone from detail and list", async () => {
      const created = await createTodo(alice, "Delete me");
      // warm the detail cache so we also prove deletion invalidates it
      await asAlice().get(`/api/todos/${created.id}`).expect(200);

      const deleted = await asAlice()
        .delete(`/api/todos/${created.id}`)
        .expect(200);
      expect(deleted.body.id).toBe(created.id);

      await asAlice().get(`/api/todos/${created.id}`).expect(404);
      const list = await asAlice().get("/api/todos?limit=100").expect(200);
      expect(
        list.body.data.map((todo: { id: string }) => todo.id)
      ).not.toContain(created.id);

      // soft delete: the row is still there
      const [row] = await app
        .get(DataSource)
        .query('SELECT "deletedAt" FROM todos WHERE id = $1', [created.id]);
      expect(row.deletedAt).not.toBeNull();
    });

    it("returns a 404 when deleting twice or deleting a missing id", async () => {
      const created = await createTodo(alice, "Delete me twice");
      await asAlice().delete(`/api/todos/${created.id}`).expect(200);

      const again = await asAlice()
        .delete(`/api/todos/${created.id}`)
        .expect(404);
      expect(again.body.code).toBe("todo.not_found");
      await asAlice().delete(`/api/todos/${randomUUID()}`).expect(404);
    });
  });

  describe("GET /api/todos (pagination, sorting, filtering)", () => {
    let carol: TestUser;

    beforeAll(async () => {
      // a fresh user so counts are exact
      carol = await registerAndLogin(app, { name: "Carol" });
      const titles = ["banana", "apple", "cherry"];
      await sequentially(titles.length, (index) =>
        createTodo(carol, titles[index] as string)
      );
      const [first] = (
        await authed(app, carol.accessToken).get(
          "/api/todos?sort=title&order=asc"
        )
      ).body.data;
      await authed(app, carol.accessToken)
        .patch(`/api/todos/${first.id}`)
        .send({ isCompleted: true });
    });

    const asCarol = () => authed(app, carol.accessToken);

    it("returns the { data, meta } envelope with defaults", async () => {
      const res = await asCarol().get("/api/todos").expect(200);

      expect(res.body.meta).toEqual({
        page: 1,
        limit: 20,
        total: 3,
        totalPages: 1,
      });
      expect(res.body.data).toHaveLength(3);
    });

    it("pages through the results", async () => {
      const page1 = await asCarol()
        .get("/api/todos?limit=2&page=1&sort=title&order=asc")
        .expect(200);
      const page2 = await asCarol()
        .get("/api/todos?limit=2&page=2&sort=title&order=asc")
        .expect(200);

      expect(page1.body.meta).toEqual({
        page: 1,
        limit: 2,
        total: 3,
        totalPages: 2,
      });
      expect(page1.body.data.map((t: { title: string }) => t.title)).toEqual([
        "apple",
        "banana",
      ]);
      expect(page2.body.data.map((t: { title: string }) => t.title)).toEqual([
        "cherry",
      ]);
    });

    it("sorts descending", async () => {
      const res = await asCarol()
        .get("/api/todos?sort=title&order=desc")
        .expect(200);

      expect(res.body.data.map((t: { title: string }) => t.title)).toEqual([
        "cherry",
        "banana",
        "apple",
      ]);
    });

    it("filters by completion", async () => {
      const done = await asCarol()
        .get("/api/todos?isCompleted=true")
        .expect(200);
      const open = await asCarol()
        .get("/api/todos?isCompleted=false")
        .expect(200);

      expect(done.body.meta.total).toBe(1);
      expect(done.body.data[0].title).toBe("apple");
      expect(open.body.meta.total).toBe(2);
    });

    it("reads 1/0 as true/false in the isCompleted filter", async () => {
      const done = await asCarol().get("/api/todos?isCompleted=1").expect(200);
      const open = await asCarol().get("/api/todos?isCompleted=0").expect(200);

      expect(done.body.meta.total).toBe(1);
      expect(open.body.meta.total).toBe(2);
    });

    it("pages without repeating or skipping rows that tie on the sort column", async () => {
      const dave = await registerAndLogin(app, { name: "Dave" });
      await sequentially(5, (index) => createTodo(dave, `task ${index}`));

      // every todo is incomplete, so `isCompleted` ties across all five rows
      const pages = await sequentially(3, async (index) => {
        const res = await authed(app, dave.accessToken)
          .get(
            `/api/todos?sort=isCompleted&order=asc&limit=2&page=${index + 1}`
          )
          .expect(200);
        return res.body.data.map((t: { id: string }) => t.id) as string[];
      });
      const seen = pages.flat();

      expect(seen).toHaveLength(5);
      expect(new Set(seen).size).toBe(5);
      expect(seen).toEqual([...seen].sort());
    });

    it.each([
      ["limit above the maximum", "limit=101"],
      ["limit below 1", "limit=0"],
      ["page below 1", "page=0"],
      ["page above the maximum", "page=10001"],
      ["a page number too large for the database offset", "page=1e21"],
      ["an unrecognised isCompleted value", "isCompleted=flase"],
      ["a non-numeric page", "page=abc"],
      ["a sort field that is not allowed", "sort=ownerId"],
      ["a bad sort order", "order=sideways"],
    ])("rejects %s with a 422", async (_label, query) => {
      const res = await asCarol().get(`/api/todos?${query}`).expect(422);

      expect(res.body.code).toBe("VALIDATION_ERROR");
    });
  });
});
