import type { Server } from "node:http";

import type { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import request from "supertest";
import { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  authed,
  createAdmin,
  loginUser,
  purgeTestUsers,
  registerAndLogin,
  registerUser,
  SECRET_LEAK,
  TEST_PASSWORD,
  uniqueEmail,
} from "./utils/auth-helpers.js";
import { createTestApp, getEmailQueue } from "./utils/bootstrap-app.js";
import type { FakeEmailQueue } from "./utils/fake-email-queue.js";

const NEW_PASSWORD = "an-entirely-new-passphrase";
const VERIFY_URL = /^http:\/\/localhost:3000\/verify-email\?token=[\w-]{20,}$/u;
const RESET_URL = /^http:\/\/localhost:3000\/reset-password\?token=/u;

describe("Auth (e2e)", () => {
  let app: INestApplication<Server>;
  let server: Server;
  let emails: FakeEmailQueue;

  const post = (path: string, body?: object) =>
    request(server).post(path).send(body);

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    emails = getEmailQueue(app);
  });

  beforeEach(() => {
    emails.clear();
  });

  afterAll(async () => {
    await purgeTestUsers(app);
    await app.close();
  });

  describe("POST /api/auth/register", () => {
    it("creates a user (role user, unverified) and never returns the password hash", async () => {
      const email = uniqueEmail("reg");

      const res = await post("/api/auth/register", {
        email,
        password: TEST_PASSWORD,
        name: "Ada Lovelace",
      }).expect(201);

      expect(res.body).toEqual({
        id: expect.any(String),
        email,
        name: "Ada Lovelace",
        role: "user",
        emailVerifiedAt: null,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });
      expect(JSON.stringify(res.body)).not.toMatch(SECRET_LEAK);
    });

    it("queues a verification email whose link points at the frontend", async () => {
      const { email } = await registerUser(app, { name: "Grace Hopper" });

      const message = emails.latest(email, "verify-email");
      expect(message).toBeDefined();
      expect(message?.subject).toContain("Verify");
      expect(message?.context).toEqual({
        name: "Grace Hopper",
        appName: "NestJS Boilerplate",
        actionUrl: expect.stringMatching(VERIFY_URL),
        expiresIn: "24 hours",
      });
    });

    it("answers 409 auth.email_taken for a duplicate address (case-insensitively)", async () => {
      const { email } = await registerUser(app);

      const res = await post("/api/auth/register", {
        email: email.toUpperCase(),
        password: TEST_PASSWORD,
        name: "Someone Else",
      }).expect(409);

      expect(res.body).toEqual(
        expect.objectContaining({
          status: 409,
          code: "auth.email_taken",
          type: "urn:problem:auth:email-taken",
        })
      );
    });

    it("normalises the address: trimmed and lower-cased, and login works with the clean form", async () => {
      const clean = uniqueEmail("mixed");
      const res = await post("/api/auth/register", {
        email: `  ${clean.toUpperCase()}  `,
        password: TEST_PASSWORD,
        name: "Mixed Case",
      }).expect(201);

      expect(res.body.email).toBe(clean);
      await loginUser(app, clean);
    });

    it.each([
      ["a too-short password", { password: "short" }],
      ["an over-long password", { password: "x".repeat(129) }],
      ["an invalid email", { email: "not-an-email" }],
      ["a blank name", { name: "   " }],
      ["a self-assigned role (mass assignment)", { role: "admin" }],
    ])("rejects %s with a 422", async (_label, override) => {
      const res = await post("/api/auth/register", {
        email: uniqueEmail(),
        password: TEST_PASSWORD,
        name: "Valid Name",
        ...override,
      }).expect(422);

      expect(res.body.code).toBe("VALIDATION_ERROR");
    });
  });

  describe("POST /api/auth/login", () => {
    it("returns a token pair and the user", async () => {
      const { email, id } = await registerUser(app);

      const res = await post("/api/auth/login", {
        email,
        password: TEST_PASSWORD,
      }).expect(200);

      expect(res.body).toEqual({
        accessToken: expect.any(String),
        refreshToken: expect.any(String),
        tokenType: "Bearer",
        expiresIn: 900,
        user: expect.objectContaining({ id, email, role: "user" }),
      });
      expect(JSON.stringify(res.body)).not.toMatch(SECRET_LEAK);
    });

    it("gives the same 401 for a wrong password and an unknown account", async () => {
      const { email } = await registerUser(app);

      const wrongPassword = await post("/api/auth/login", {
        email,
        password: "definitely-the-wrong-password",
      }).expect(401);
      const unknownUser = await post("/api/auth/login", {
        email: uniqueEmail("ghost"),
        password: TEST_PASSWORD,
      }).expect(401);

      expect(wrongPassword.body.code).toBe("auth.invalid_credentials");
      expect(unknownUser.body.code).toBe("auth.invalid_credentials");
      expect(unknownUser.body.detail).toBe(wrongPassword.body.detail);
    });

    it("rejects malformed input with a 422", async () => {
      await post("/api/auth/login", { email: "nope" }).expect(422);
      await post("/api/auth/login", {}).expect(422);
    });
  });

  describe("GET /api/auth/me and access-token validation", () => {
    it("returns the signed-in user", async () => {
      const user = await registerAndLogin(app);

      const res = await authed(app, user.accessToken)
        .get("/api/auth/me")
        .expect(200);

      expect(res.body).toEqual(
        expect.objectContaining({ id: user.id, email: user.email })
      );
    });

    describe("rejects bad tokens with 401 auth.invalid_token", () => {
      const auth = () => app.get(ConfigService).getOrThrow("auth");
      const jwt = () => app.get(JwtService);
      const claims = (id: string) => ({
        sub: id,
        email: "x@example.test",
        role: "admin",
        typ: "access",
      });

      it("an expired token", async () => {
        const user = await registerAndLogin(app);
        const token = await jwt().signAsync(
          { ...claims(user.id), exp: Math.floor(Date.now() / 1000) - 60 },
          { secret: auth().accessSecret, issuer: auth().issuer }
        );

        const res = await authed(app, token).get("/api/auth/me").expect(401);

        expect(res.body.code).toBe("auth.invalid_token");
      });

      it("a token signed with the wrong secret", async () => {
        const user = await registerAndLogin(app);
        const token = await jwt().signAsync(claims(user.id), {
          secret: "some-other-secret-that-is-long-enough-xx",
          issuer: auth().issuer,
          expiresIn: 600,
        });

        await authed(app, token).get("/api/auth/me").expect(401);
      });

      it("a token from another issuer", async () => {
        const user = await registerAndLogin(app);
        const token = await jwt().signAsync(claims(user.id), {
          secret: auth().accessSecret,
          issuer: "somebody-else",
          expiresIn: 600,
        });

        await authed(app, token).get("/api/auth/me").expect(401);
      });

      it("a refresh token presented as an access token", async () => {
        const user = await registerAndLogin(app);

        const res = await authed(app, user.refreshToken)
          .get("/api/auth/me")
          .expect(401);

        expect(res.body.code).toBe("auth.invalid_token");
      });

      it("a non-bearer Authorization header", async () => {
        const res = await request(server)
          .get("/api/auth/me")
          .set("Authorization", "Basic dXNlcjpwYXNz")
          .expect(401);

        expect(res.body.code).toBe("auth.missing_token");
      });
    });
  });

  describe("email verification", () => {
    it("verifies with the emailed token, exactly once", async () => {
      const user = await registerAndLogin(app);
      const token = emails.tokenFor(user.email, "verify-email");

      await post("/api/auth/verify-email", { token }).expect(204);

      const me = await authed(app, user.accessToken).get("/api/auth/me");
      expect(me.body.emailVerifiedAt).toEqual(expect.any(String));

      const again = await post("/api/auth/verify-email", { token }).expect(400);
      expect(again.body.code).toBe("auth.invalid_action_token");
    });

    it("rejects unknown and expired tokens", async () => {
      await post("/api/auth/verify-email", { token: "garbage" }).expect(400);

      const user = await registerAndLogin(app);
      const token = emails.tokenFor(user.email, "verify-email");
      await app
        .get(DataSource)
        .query(
          `UPDATE one_time_tokens SET "expiresAt" = now() - interval '1 minute' WHERE "userId" = $1`,
          [user.id]
        );

      await post("/api/auth/verify-email", { token }).expect(400);
    });

    it("does not accept a password-reset token", async () => {
      const user = await registerAndLogin(app);
      await post("/api/auth/forgot-password", { email: user.email });
      const resetToken = await emails.waitForToken(
        user.email,
        "reset-password"
      );

      await post("/api/auth/verify-email", { token: resetToken }).expect(400);
      // ... and it was not consumed by the failed attempt
      await post("/api/auth/reset-password", {
        token: resetToken,
        password: NEW_PASSWORD,
      }).expect(204);
    });

    it("resend-verification requires a session, queues a new email and invalidates the old link", async () => {
      const user = await registerAndLogin(app);
      const oldToken = emails.tokenFor(user.email, "verify-email");

      await post("/api/auth/resend-verification").expect(401);
      await authed(app, user.accessToken)
        .post("/api/auth/resend-verification")
        .expect(202);

      const newToken = emails.tokenFor(user.email, "verify-email");
      expect(newToken).not.toBe(oldToken);
      expect(emails.to(user.email)).toHaveLength(2);
      await post("/api/auth/verify-email", { token: oldToken }).expect(400);
      await post("/api/auth/verify-email", { token: newToken }).expect(204);
    });

    it("resend-verification is a quiet no-op for an already verified user", async () => {
      const user = await registerAndLogin(app);
      await post("/api/auth/verify-email", {
        token: emails.tokenFor(user.email, "verify-email"),
      }).expect(204);
      emails.clear();

      await authed(app, user.accessToken)
        .post("/api/auth/resend-verification")
        .expect(202);

      expect(emails.sent).toHaveLength(0);
    });
  });

  describe("refresh-token rotation", () => {
    it("exchanges a refresh token for a new, working pair", async () => {
      const user = await registerAndLogin(app);

      const res = await post("/api/auth/refresh", {
        refreshToken: user.refreshToken,
      }).expect(200);

      expect(res.body.refreshToken).not.toBe(user.refreshToken);
      // (access tokens have no jti, so one issued in the same second as the
      // previous one can legitimately be identical; only the refresh token
      // is single-use and must change)
      expect(res.body.user.id).toBe(user.id);
      await authed(app, res.body.accessToken).get("/api/auth/me").expect(200);
    });

    it("treats a replayed token as theft: 401 and the whole family is revoked", async () => {
      const user = await registerAndLogin(app);
      const rotated = await post("/api/auth/refresh", {
        refreshToken: user.refreshToken,
      }).expect(200);

      const replay = await post("/api/auth/refresh", {
        refreshToken: user.refreshToken,
      }).expect(401);
      expect(replay.body.code).toBe("auth.refresh_token_reused");

      // the legitimate, newest token died with its family
      await post("/api/auth/refresh", {
        refreshToken: rotated.body.refreshToken,
      }).expect(401);

      // a fresh login starts a new, healthy family
      const relogin = await loginUser(app, user.email);
      await post("/api/auth/refresh", {
        refreshToken: relogin.refreshToken,
      }).expect(200);
    });

    it("lets exactly one of two concurrent refreshes with the same token win", async () => {
      const user = await registerAndLogin(app);

      const results = await Promise.all([
        post("/api/auth/refresh", { refreshToken: user.refreshToken }),
        post("/api/auth/refresh", { refreshToken: user.refreshToken }),
      ]);

      expect(results.map((res) => res.status).sort()).toEqual([200, 401]);
    });

    it("leaves other sessions (families) of the same user alone", async () => {
      const first = await registerAndLogin(app);
      const second = await loginUser(app, first.email);

      await post("/api/auth/refresh", { refreshToken: first.refreshToken });
      await post("/api/auth/refresh", {
        refreshToken: first.refreshToken,
      }).expect(401);

      await post("/api/auth/refresh", {
        refreshToken: second.refreshToken,
      }).expect(200);
    });

    it("rejects garbage, an access token, and a body without a token", async () => {
      const user = await registerAndLogin(app);

      const garbage = await post("/api/auth/refresh", {
        refreshToken: "garbage",
      }).expect(401);
      expect(garbage.body.code).toBe("auth.invalid_refresh_token");
      await post("/api/auth/refresh", {
        refreshToken: user.accessToken,
      }).expect(401);
      await post("/api/auth/refresh", {}).expect(422);
    });
  });

  describe("POST /api/auth/logout", () => {
    it("revokes the session: its refresh token stops working", async () => {
      const user = await registerAndLogin(app);

      await post("/api/auth/logout", {
        refreshToken: user.refreshToken,
      }).expect(204);

      await post("/api/auth/refresh", {
        refreshToken: user.refreshToken,
      }).expect(401);
    });

    it("is idempotent and never leaks whether a token was valid", async () => {
      const user = await registerAndLogin(app);

      await post("/api/auth/logout", {
        refreshToken: user.refreshToken,
      }).expect(204);
      await post("/api/auth/logout", {
        refreshToken: user.refreshToken,
      }).expect(204);
      await post("/api/auth/logout", { refreshToken: "garbage" }).expect(204);
    });

    it("works without a valid access token (it may already have expired)", async () => {
      const user = await registerAndLogin(app);

      await request(server)
        .post("/api/auth/logout")
        .set("Authorization", "Bearer expired-or-garbage")
        .send({ refreshToken: user.refreshToken })
        .expect(204);
    });

    it("does not revoke already-issued access tokens (they are stateless)", async () => {
      const user = await registerAndLogin(app);
      await post("/api/auth/logout", { refreshToken: user.refreshToken });

      // documented trade-off, see ADR-0006: valid until JWT_ACCESS_TTL elapses
      await authed(app, user.accessToken).get("/api/auth/me").expect(200);
    });
  });

  describe("forgot / reset password", () => {
    it("answers 202 for unknown addresses without sending anything", async () => {
      await post("/api/auth/forgot-password", {
        email: uniqueEmail("ghost"),
      }).expect(202);

      expect(emails.sent).toHaveLength(0);
    });

    it("queues a reset email for a known address", async () => {
      const user = await registerAndLogin(app);

      await post("/api/auth/forgot-password", { email: user.email }).expect(
        202
      );

      const message = await emails.waitFor(user.email, "reset-password");
      expect(message.context.actionUrl).toMatch(RESET_URL);
      expect(message.context.expiresIn).toBe("1 hour");
    });

    it("resets the password, signs out old sessions, and burns the token", async () => {
      const user = await registerAndLogin(app);
      await post("/api/auth/forgot-password", { email: user.email });
      const token = await emails.waitForToken(user.email, "reset-password");

      await post("/api/auth/reset-password", {
        token,
        password: NEW_PASSWORD,
      }).expect(204);

      await post("/api/auth/login", {
        email: user.email,
        password: TEST_PASSWORD,
      }).expect(401);
      await loginUser(app, user.email, NEW_PASSWORD);
      await post("/api/auth/refresh", {
        refreshToken: user.refreshToken,
      }).expect(401);
      const reuse = await post("/api/auth/reset-password", {
        token,
        password: "yet-another-passphrase",
      }).expect(400);
      expect(reuse.body.code).toBe("auth.invalid_action_token");
    });

    it("validates the new password before spending the token", async () => {
      const user = await registerAndLogin(app);
      await post("/api/auth/forgot-password", { email: user.email });
      const token = await emails.waitForToken(user.email, "reset-password");

      await post("/api/auth/reset-password", {
        token,
        password: "short",
      }).expect(422);

      await post("/api/auth/reset-password", {
        token,
        password: NEW_PASSWORD,
      }).expect(204);
    });

    it("only the newest reset link works", async () => {
      const user = await registerAndLogin(app);
      await post("/api/auth/forgot-password", { email: user.email });
      const older = await emails.waitForToken(user.email, "reset-password");
      await post("/api/auth/forgot-password", { email: user.email });
      const newer = await emails.waitForToken(user.email, "reset-password", 2);

      await post("/api/auth/reset-password", {
        token: older,
        password: NEW_PASSWORD,
      }).expect(400);
      await post("/api/auth/reset-password", {
        token: newer,
        password: NEW_PASSWORD,
      }).expect(204);
    });
  });

  describe("roles", () => {
    it("forbids a plain user from admin routes and admits an admin", async () => {
      const user = await registerAndLogin(app);
      const admin = await createAdmin(app);

      const denied = await authed(app, user.accessToken)
        .get("/api/users")
        .expect(403);
      expect(denied.body.code).toBe("auth.forbidden");
      await authed(app, admin.accessToken).get("/api/users").expect(200);
    });
  });

  describe("deleted accounts", () => {
    it("a soft-deleted user can no longer refresh, log in or call /me", async () => {
      const user = await registerAndLogin(app);
      const admin = await createAdmin(app);

      await authed(app, admin.accessToken)
        .delete(`/api/users/${user.id}`)
        .expect(200);

      const refresh = await post("/api/auth/refresh", {
        refreshToken: user.refreshToken,
      }).expect(401);
      expect(refresh.body.code).toBe("auth.invalid_refresh_token");
      await post("/api/auth/login", {
        email: user.email,
        password: TEST_PASSWORD,
      }).expect(401);
      await authed(app, user.accessToken).get("/api/auth/me").expect(401);
    });

    it("but a still-valid access token keeps working until it expires (documented lag)", async () => {
      const user = await registerAndLogin(app);
      const admin = await createAdmin(app);
      await authed(app, admin.accessToken)
        .delete(`/api/users/${user.id}`)
        .expect(200);

      // Routes that only need the token's claims are not re-checked against
      // the database: the deleted-user lag is at most JWT_ACCESS_TTL. ADR-0006.
      await authed(app, user.accessToken).get("/api/todos").expect(200);
    });
  });
});
