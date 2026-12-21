import "reflect-metadata";

import { BadRequestException, UnauthorizedException } from "@nestjs/common";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import { AuthService, formatDuration } from "./auth.service.js";
import { hashPassword, needsRehash, verifyAgainstDummy } from "./password.js";

vi.mock("./password.js", () => ({
  hashPassword: vi.fn(async (password: string) => `hashed:${password}`),
  verifyPassword: vi.fn(
    async (password: string, stored: string) => stored === `hashed:${password}`
  ),
  verifyAgainstDummy: vi.fn(async () => undefined),
  needsRehash: vi.fn(() => false),
}));

const config = {
  frontendUrl: "https://app.example.com",
  emailVerificationTtl: 86_400,
  passwordResetTtl: 3600,
};
const appConfigs = { name: "Boilerplate" };
const user = {
  id: "u1",
  email: "ada@example.com",
  name: "Ada",
  role: "user",
  passwordHash: "hashed:correct-password",
  emailVerifiedAt: null,
};

describe("AuthService", () => {
  let usersService: Record<
    | "create"
    | "findById"
    | "findByEmail"
    | "findByEmailWithPasswordHash"
    | "markEmailVerified"
    | "updatePasswordHash",
    Mock
  >;
  let tokenService: Record<
    "issueForLogin" | "rotate" | "revoke" | "revokeAllForUser",
    Mock
  >;
  let oneTimeTokens: Record<"issue" | "consume", Mock>;
  let emailQueue: { enqueue: Mock };
  let service: AuthService;

  beforeEach(() => {
    vi.clearAllMocks();
    usersService = {
      create: vi.fn().mockResolvedValue(user),
      findById: vi.fn().mockResolvedValue(user),
      findByEmail: vi.fn().mockResolvedValue(user),
      findByEmailWithPasswordHash: vi.fn().mockResolvedValue(user),
      markEmailVerified: vi.fn(),
      updatePasswordHash: vi.fn(),
    };
    tokenService = {
      issueForLogin: vi
        .fn()
        .mockResolvedValue({ accessToken: "a", refreshToken: "r" }),
      rotate: vi.fn(),
      revoke: vi.fn(),
      revokeAllForUser: vi.fn(),
    };
    oneTimeTokens = {
      issue: vi.fn().mockResolvedValue("raw-token"),
      consume: vi.fn(),
    };
    emailQueue = { enqueue: vi.fn().mockResolvedValue(true) };
    service = new AuthService(
      usersService as never,
      tokenService as never,
      oneTimeTokens as never,
      emailQueue as never,
      config as never,
      appConfigs as never
    );
  });

  describe("register", () => {
    it("stores a password hash (never the password) and queues a verification email with every template variable", async () => {
      const result = await service.register({
        email: "ada@example.com",
        password: "correct-password",
        name: "Ada",
      });

      expect(result).toBe(user);
      expect(usersService.create).toHaveBeenCalledWith({
        email: "ada@example.com",
        name: "Ada",
        passwordHash: "hashed:correct-password",
      });
      expect(oneTimeTokens.issue).toHaveBeenCalledWith(
        "u1",
        "email_verification",
        86_400
      );
      expect(emailQueue.enqueue).toHaveBeenCalledWith({
        to: "ada@example.com",
        subject: "Verify your Boilerplate email",
        template: "verify-email",
        context: {
          name: "Ada",
          appName: "Boilerplate",
          actionUrl: "https://app.example.com/verify-email?token=raw-token",
          expiresIn: "24 hours",
        },
      });
    });

    it("still succeeds when the email could not be queued", async () => {
      emailQueue.enqueue.mockResolvedValue(false);
      await expect(
        service.register({
          email: "a@b.c",
          password: "correct-password",
          name: "A",
        })
      ).resolves.toBe(user);
    });
  });

  describe("login", () => {
    it("returns tokens and the user for correct credentials", async () => {
      const result = await service.login({
        email: "ada@example.com",
        password: "correct-password",
      });
      expect(result.user).toBe(user);
      expect(tokenService.issueForLogin).toHaveBeenCalledWith(user);
    });

    it("rejects a wrong password with the generic invalid-credentials error", async () => {
      await expect(
        service.login({ email: "ada@example.com", password: "wrong-password" })
      ).rejects.toMatchObject({
        response: { code: "auth.invalid_credentials" },
      });
      expect(tokenService.issueForLogin).not.toHaveBeenCalled();
    });

    it("rejects an unknown email with the same error, after burning equivalent CPU", async () => {
      usersService.findByEmailWithPasswordHash.mockResolvedValue(null);

      await expect(
        service.login({
          email: "nobody@example.com",
          password: "whatever-password",
        })
      ).rejects.toMatchObject({
        response: { code: "auth.invalid_credentials" },
      });
      expect(verifyAgainstDummy).toHaveBeenCalledWith("whatever-password");
    });

    it("transparently upgrades a hash made with weaker parameters", async () => {
      vi.mocked(needsRehash).mockReturnValueOnce(true);

      await service.login({
        email: "ada@example.com",
        password: "correct-password",
      });

      expect(hashPassword).toHaveBeenCalledWith("correct-password");
      expect(usersService.updatePasswordHash).toHaveBeenCalledWith(
        "u1",
        "hashed:correct-password"
      );
    });
  });

  describe("me", () => {
    it("returns the user", async () => {
      await expect(service.me("u1")).resolves.toBe(user);
    });

    it("rejects a token whose user was deleted", async () => {
      usersService.findById.mockResolvedValue(null);
      await expect(service.me("gone")).rejects.toBeInstanceOf(
        UnauthorizedException
      );
    });
  });

  describe("verifyEmail", () => {
    it("marks the owner verified when the token is valid", async () => {
      oneTimeTokens.consume.mockResolvedValue({ userId: "u1" });
      await service.verifyEmail("tok");
      expect(oneTimeTokens.consume).toHaveBeenCalledWith(
        "tok",
        "email_verification"
      );
      expect(usersService.markEmailVerified).toHaveBeenCalledWith("u1");
    });

    it("rejects an invalid, expired or used token", async () => {
      oneTimeTokens.consume.mockResolvedValue(null);
      await expect(service.verifyEmail("bad")).rejects.toBeInstanceOf(
        BadRequestException
      );
      expect(usersService.markEmailVerified).not.toHaveBeenCalled();
    });
  });

  describe("resendVerificationEmail", () => {
    it("sends a fresh link to an unverified user", async () => {
      await service.resendVerificationEmail("u1");
      expect(emailQueue.enqueue).toHaveBeenCalledTimes(1);
    });

    it("does nothing for an already verified user", async () => {
      usersService.findById.mockResolvedValue({
        ...user,
        emailVerifiedAt: new Date(),
      });
      await service.resendVerificationEmail("u1");
      expect(emailQueue.enqueue).not.toHaveBeenCalled();
    });
  });

  describe("forgotPassword", () => {
    it("queues a reset email for a known address", async () => {
      await service.forgotPassword("ada@example.com");
      await vi.waitFor(() => expect(emailQueue.enqueue).toHaveBeenCalled());
      expect(oneTimeTokens.issue).toHaveBeenCalledWith(
        "u1",
        "password_reset",
        3600
      );
      expect(emailQueue.enqueue).toHaveBeenCalledWith(
        expect.objectContaining({
          template: "reset-password",
          context: expect.objectContaining({
            actionUrl: "https://app.example.com/reset-password?token=raw-token",
            expiresIn: "1 hour",
          }),
        })
      );
    });

    it("returns without waiting for the token or the queue, so timing doesn't reveal the account", async () => {
      oneTimeTokens.issue.mockReturnValue(new Promise(() => undefined));
      await expect(
        service.forgotPassword("ada@example.com")
      ).resolves.toBeUndefined();
      expect(emailQueue.enqueue).not.toHaveBeenCalled();
    });

    it("does not reject when issuing the token fails", async () => {
      oneTimeTokens.issue.mockRejectedValue(new Error("db down"));
      await expect(
        service.forgotPassword("ada@example.com")
      ).resolves.toBeUndefined();
      await vi.waitFor(() => expect(oneTimeTokens.issue).toHaveBeenCalled());
      expect(emailQueue.enqueue).not.toHaveBeenCalled();
    });

    it("silently does nothing for an unknown address (no account enumeration)", async () => {
      usersService.findByEmail.mockResolvedValue(null);
      await expect(
        service.forgotPassword("nobody@example.com")
      ).resolves.toBeUndefined();
      expect(emailQueue.enqueue).not.toHaveBeenCalled();
      expect(oneTimeTokens.issue).not.toHaveBeenCalled();
    });
  });

  describe("resetPassword", () => {
    it("sets the new password hash and signs out every session", async () => {
      oneTimeTokens.consume.mockResolvedValue({ userId: "u1" });

      await service.resetPassword("tok", "brand-new-password");

      expect(oneTimeTokens.consume).toHaveBeenCalledWith(
        "tok",
        "password_reset"
      );
      expect(usersService.updatePasswordHash).toHaveBeenCalledWith(
        "u1",
        "hashed:brand-new-password"
      );
      expect(tokenService.revokeAllForUser).toHaveBeenCalledWith("u1");
    });

    it("rejects an invalid token without changing anything", async () => {
      oneTimeTokens.consume.mockResolvedValue(null);
      await expect(
        service.resetPassword("bad", "brand-new-password")
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(usersService.updatePasswordHash).not.toHaveBeenCalled();
      expect(tokenService.revokeAllForUser).not.toHaveBeenCalled();
    });
  });

  it("delegates refresh and logout to the token service", async () => {
    tokenService.rotate.mockResolvedValue({ pair: {}, user });
    await service.refresh("r1");
    await service.logout("r1");
    expect(tokenService.rotate).toHaveBeenCalledWith("r1");
    expect(tokenService.revoke).toHaveBeenCalledWith("r1");
  });
});

describe("formatDuration", () => {
  it.each([
    [86_400, "24 hours"],
    [3600, "1 hour"],
    [7200, "2 hours"],
    [1800, "30 minutes"],
    [60, "1 minute"],
    [10, "1 minute"],
  ])("%i seconds -> %s", (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected);
  });
});
