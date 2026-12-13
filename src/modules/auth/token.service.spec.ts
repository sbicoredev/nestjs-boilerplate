import "reflect-metadata";

import { UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import { TokenService } from "./token.service.js";
import { sha256 } from "./token-hash.js";

const config = {
  accessSecret: "a".repeat(40),
  refreshSecret: "b".repeat(40),
  accessTtl: 900,
  refreshTtl: 3600 * 24,
  issuer: "test-issuer",
};
const user = { id: "user-1", email: "ada@example.com", role: "user" } as never;

describe("TokenService", () => {
  let jwt: JwtService;
  let usersService: { findById: Mock };
  let repo: {
    insert: Mock;
    findOneBy: Mock;
    update: Mock;
    manager: { transaction: Mock };
  };
  let txUpdateResult: { affected: number };
  let service: TokenService;

  beforeEach(() => {
    jwt = new JwtService({});
    usersService = { findById: vi.fn().mockResolvedValue(user) };
    txUpdateResult = { affected: 1 };
    const txRepo = { insert: vi.fn() };
    const manager = {
      createQueryBuilder: () => {
        const builder: Record<string, unknown> = {};
        for (const method of ["update", "set", "where"]) {
          builder[method] = () => builder;
        }
        builder.execute = () => Promise.resolve(txUpdateResult);
        return builder;
      },
      getRepository: () => txRepo,
    };
    repo = {
      insert: vi.fn(),
      findOneBy: vi.fn(),
      update: vi.fn().mockResolvedValue({ affected: 1 }),
      manager: { transaction: vi.fn((cb) => cb(manager)) },
    };
    (repo as unknown as { txRepo: typeof txRepo }).txRepo = txRepo;
    service = new TokenService(
      jwt,
      usersService as never,
      repo as never,
      config as never
    );
  });

  describe("issueForLogin", () => {
    it("issues a verifiable access token and a refresh token stored only as a hash", async () => {
      const pair = await service.issueForLogin(user);

      expect(pair).toMatchObject({ tokenType: "Bearer", expiresIn: 900 });
      await expect(
        service.verifyAccessToken(pair.accessToken)
      ).resolves.toEqual({
        id: "user-1",
        email: "ada@example.com",
        role: "user",
      });

      const row = repo.insert.mock.calls[0]?.[0];
      expect(row.tokenHash).toBe(sha256(pair.refreshToken));
      expect(JSON.stringify(row)).not.toContain(pair.refreshToken);
      expect(row.revokedAt).toBeNull();
      expect(row.expiresAt.getTime()).toBeGreaterThan(Date.now());
    });
  });

  describe("verifyAccessToken", () => {
    it("rejects garbage, wrong-secret tokens and refresh tokens used as access tokens", async () => {
      const pair = await service.issueForLogin(user);
      const forged = await jwt.signAsync(
        { sub: "x", typ: "access" },
        { secret: "z".repeat(40), issuer: config.issuer }
      );

      await Promise.all(
        ["garbage", forged, pair.refreshToken].map((token) =>
          expect(service.verifyAccessToken(token)).rejects.toBeInstanceOf(
            UnauthorizedException
          )
        )
      );
    });

    it("rejects an expired token", async () => {
      const expired = await jwt.signAsync(
        { sub: "x", email: "a@b.c", role: "user", typ: "access" },
        { secret: config.accessSecret, issuer: config.issuer, expiresIn: -10 }
      );
      await expect(service.verifyAccessToken(expired)).rejects.toBeInstanceOf(
        UnauthorizedException
      );
    });

    it("rejects a token from another issuer", async () => {
      const other = await jwt.signAsync(
        { sub: "x", email: "a@b.c", role: "user", typ: "access" },
        { secret: config.accessSecret, issuer: "someone-else", expiresIn: 60 }
      );
      await expect(service.verifyAccessToken(other)).rejects.toBeInstanceOf(
        UnauthorizedException
      );
    });
  });

  describe("rotate", () => {
    async function issuedRefresh() {
      const pair = await service.issueForLogin(user);
      const [[row]] = repo.insert.mock.calls as [[Record<string, unknown>]];
      repo.insert.mockClear();
      return { pair, row };
    }

    it("revokes the old token and issues a new one in the same family", async () => {
      const { pair, row } = await issuedRefresh();
      repo.findOneBy.mockResolvedValue({ ...row, revokedAt: null });

      const result = await service.rotate(pair.refreshToken);

      expect(result.user).toBe(user);
      expect(result.pair.refreshToken).not.toBe(pair.refreshToken);
      const { txRepo } = repo as unknown as { txRepo: { insert: Mock } };
      const inserted = txRepo.insert.mock.calls[0]?.[0];
      expect(inserted.familyId).toBe(row.familyId);
      expect(inserted.tokenHash).toBe(sha256(result.pair.refreshToken));
    });

    it("treats an already-revoked token as replay and revokes the whole family", async () => {
      const { pair, row } = await issuedRefresh();
      repo.findOneBy.mockResolvedValue({ ...row, revokedAt: new Date() });

      await expect(service.rotate(pair.refreshToken)).rejects.toMatchObject({
        response: { code: "auth.refresh_token_reused" },
      });
      expect(repo.update).toHaveBeenCalledWith(
        expect.objectContaining({ familyId: row.familyId }),
        expect.objectContaining({ revokedAt: expect.any(Date) })
      );
    });

    it("treats a lost compare-and-set race as replay", async () => {
      const { pair, row } = await issuedRefresh();
      repo.findOneBy.mockResolvedValue({ ...row, revokedAt: null });
      txUpdateResult.affected = 0;

      await expect(service.rotate(pair.refreshToken)).rejects.toMatchObject({
        response: { code: "auth.refresh_token_reused" },
      });
      expect(repo.update).toHaveBeenCalled();
    });

    it("rejects a refresh token that is not in the database", async () => {
      const { pair } = await issuedRefresh();
      repo.findOneBy.mockResolvedValue(null);
      await expect(service.rotate(pair.refreshToken)).rejects.toMatchObject({
        response: { code: "auth.invalid_refresh_token" },
      });
    });

    it("rejects an expired stored token", async () => {
      const { pair, row } = await issuedRefresh();
      repo.findOneBy.mockResolvedValue({
        ...row,
        revokedAt: null,
        expiresAt: new Date(Date.now() - 1000),
      });
      await expect(service.rotate(pair.refreshToken)).rejects.toMatchObject({
        response: { code: "auth.invalid_refresh_token" },
      });
    });

    it("rejects an access token (or garbage) presented as a refresh token", async () => {
      const { pair } = await issuedRefresh();
      await Promise.all(
        [pair.accessToken, "garbage"].map((token) =>
          expect(service.rotate(token)).rejects.toBeInstanceOf(
            UnauthorizedException
          )
        )
      );
    });

    it("refuses a deleted user and revokes their family", async () => {
      const { pair, row } = await issuedRefresh();
      repo.findOneBy.mockResolvedValue({ ...row, revokedAt: null });
      usersService.findById.mockResolvedValue(null);

      await expect(service.rotate(pair.refreshToken)).rejects.toBeInstanceOf(
        UnauthorizedException
      );
      expect(repo.update).toHaveBeenCalled();
    });
  });

  describe("revoke / revokeAllForUser", () => {
    it("revoke() ends the family of a known token and ignores unknown ones", async () => {
      repo.findOneBy.mockResolvedValueOnce({ familyId: "fam" });
      await service.revoke("some-token");
      expect(repo.update).toHaveBeenCalledWith(
        expect.objectContaining({ familyId: "fam" }),
        expect.any(Object)
      );

      repo.update.mockClear();
      repo.findOneBy.mockResolvedValueOnce(null);
      await expect(service.revoke("unknown")).resolves.toBeUndefined();
      expect(repo.update).not.toHaveBeenCalled();
    });

    it("revokeAllForUser() revokes every live token of the user", async () => {
      await service.revokeAllForUser("user-1");
      expect(repo.update).toHaveBeenCalledWith(
        expect.objectContaining({ userId: "user-1" }),
        expect.objectContaining({ revokedAt: expect.any(Date) })
      );
    });
  });
});
