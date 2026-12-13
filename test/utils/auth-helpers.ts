import { randomUUID } from "node:crypto";
import type { Server } from "node:http";

import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { DataSource } from "typeorm";

import { hashPassword } from "../../src/modules/auth/password.js";
import { User } from "../../src/modules/users/entities/user.entity.js";

type TestApp = INestApplication<Server>;

/** Matches anything that looks like a leaked password hash. */
export const SECRET_LEAK = /passwordHash|scrypt\$/u;

export const TEST_PASSWORD = "correct-horse-battery-staple";
/** Every e2e user lives under this domain so one DELETE can clean them all up. */
export const TEST_EMAIL_DOMAIN = "example.test";

export function uniqueEmail(label = "user"): string {
  return `${label}-${randomUUID()}@${TEST_EMAIL_DOMAIN}`;
}

export interface Credentials {
  email: string;
  password: string;
  name: string;
}

export interface TestUser extends Credentials {
  id: string;
  accessToken: string;
  refreshToken: string;
}

function credentials(overrides: Partial<Credentials> = {}): Credentials {
  return {
    email: overrides.email ?? uniqueEmail(),
    password: overrides.password ?? TEST_PASSWORD,
    name: overrides.name ?? "Test User",
  };
}

/** POST /api/auth/register (expects 201). */
export async function registerUser(
  app: TestApp,
  overrides: Partial<Credentials> = {}
): Promise<Credentials & { id: string }> {
  const creds = credentials(overrides);
  const res = await request(app.getHttpServer())
    .post("/api/auth/register")
    .send(creds)
    .expect(201);
  return { ...creds, id: res.body.id as string };
}

/** POST /api/auth/login (expects 200). Returns the raw response body. */
export async function loginUser(
  app: TestApp,
  email: string,
  password: string = TEST_PASSWORD
) {
  const res = await request(app.getHttpServer())
    .post("/api/auth/login")
    .send({ email, password })
    .expect(200);
  return res.body as {
    accessToken: string;
    refreshToken: string;
    tokenType: "Bearer";
    expiresIn: number;
    user: { id: string; email: string; role: "user" | "admin" };
  };
}

export async function registerAndLogin(
  app: TestApp,
  overrides: Partial<Credentials> = {}
): Promise<TestUser> {
  const registered = await registerUser(app, overrides);
  const body = await loginUser(app, registered.email, registered.password);
  return {
    ...registered,
    accessToken: body.accessToken,
    refreshToken: body.refreshToken,
  };
}

/**
 * There is deliberately no public way to become an admin, so tests insert one
 * straight into the database (the same thing the seed script does) and then
 * sign in through the real login endpoint.
 */
export async function createAdmin(
  app: TestApp,
  overrides: Partial<Credentials> = {}
): Promise<TestUser> {
  const creds = credentials({ name: "Test Admin", ...overrides });
  const users = app.get(DataSource).getRepository(User);
  const admin = await users.save(
    users.create({
      email: creds.email,
      name: creds.name,
      passwordHash: await hashPassword(creds.password),
      role: "admin",
      emailVerifiedAt: new Date(),
    })
  );
  const body = await loginUser(app, creds.email, creds.password);
  return {
    ...creds,
    id: admin.id,
    accessToken: body.accessToken,
    refreshToken: body.refreshToken,
  };
}

/** supertest agent that sends `Authorization: Bearer <token>` on every call. */
export function authed(app: TestApp, accessToken: string) {
  const server = app.getHttpServer();
  const auth = `Bearer ${accessToken}`;
  return {
    get: (path: string) => request(server).get(path).set("Authorization", auth),
    post: (path: string) =>
      request(server).post(path).set("Authorization", auth),
    patch: (path: string) =>
      request(server).patch(path).set("Authorization", auth),
    delete: (path: string) =>
      request(server).delete(path).set("Authorization", auth),
  };
}

/** Hard-deletes every e2e user (tokens and todos go with them via ON DELETE CASCADE). */
export async function purgeTestUsers(app: TestApp): Promise<void> {
  await app
    .get(DataSource)
    .query("DELETE FROM users WHERE email LIKE $1", [`%@${TEST_EMAIL_DOMAIN}`]);
}

/** Convenience for tests that only need the captured emails. */
export { getEmailQueue } from "./bootstrap-app.js";

/**
 * Runs `fn` `count` times strictly one after another. Rate-limit counters
 * live in Redis, so parallel requests could all be admitted before any of
 * them has incremented the count.
 */
export async function sequentially<T>(
  count: number,
  fn: (index: number) => Promise<T>
): Promise<T[]> {
  const results: T[] = [];
  for (let index = 0; index < count; index += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: the requests must be sequential to hit a counter deterministically
    results.push(await fn(index));
  }
  return results;
}
