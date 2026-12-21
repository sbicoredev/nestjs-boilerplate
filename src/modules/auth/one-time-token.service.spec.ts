import "reflect-metadata";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OneTimeToken } from "./entities/one-time-token.entity.js";
import { OneTimeTokenService } from "./one-time-token.service.js";
import { sha256 } from "./token-hash.js";

type Call = [method: string, ...args: unknown[]];

/** A query builder that records the chain and resolves `execute()` to `result`. */
function recordingBuilder(calls: Call[], result: unknown = { raw: [] }) {
  const builder: Record<string, unknown> = {};
  for (const method of ["update", "set", "where", "returning"]) {
    builder[method] = (...args: unknown[]) => {
      calls.push([method, ...args]);
      return builder;
    };
  }
  builder.execute = () => {
    calls.push(["execute"]);
    return Promise.resolve(result);
  };
  return builder;
}

const whereClause = (calls: Call[]) => calls.find(([m]) => m === "where");

describe("OneTimeTokenService", () => {
  describe("issue", () => {
    let calls: Call[];
    let inserted: Record<string, unknown>[];
    let service: OneTimeTokenService;

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
      calls = [];
      inserted = [];
      const manager = {
        createQueryBuilder: () => recordingBuilder(calls),
        getRepository: () => ({
          insert: (row: Record<string, unknown>) => {
            calls.push(["insert"]);
            inserted.push(row);
            return Promise.resolve();
          },
        }),
      };
      const repo = {
        manager: {
          transaction: (work: (m: unknown) => Promise<void>) => work(manager),
        },
      };
      service = new OneTimeTokenService(repo as never);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("returns a raw token but stores only its sha256", async () => {
      const raw = await service.issue("user-1", "password_reset", 3600);

      expect(raw.length).toBeGreaterThanOrEqual(32);
      expect(inserted).toHaveLength(1);
      expect(inserted[0]?.tokenHash).toBe(sha256(raw));
      expect(JSON.stringify(inserted[0])).not.toContain(raw);
    });

    it("stores the owner, the type and an expiry ttlSeconds from now", async () => {
      await service.issue("user-1", "email_verification", 90);

      expect(inserted[0]).toMatchObject({
        userId: "user-1",
        type: "email_verification",
        usedAt: null,
        expiresAt: new Date("2026-01-01T00:01:30.000Z"),
      });
      expect(inserted[0]?.id).toEqual(expect.any(String));
    });

    it("invalidates the user's earlier unused tokens of that type before inserting", async () => {
      await service.issue("user-1", "password_reset", 3600);

      const order = calls.map(([m]) => m);
      expect(order.indexOf("execute")).toBeLessThan(order.indexOf("insert"));

      const [, sql, params] = whereClause(calls) ?? [];
      expect(sql).toContain('"usedAt" IS NULL');
      expect(params).toEqual({ userId: "user-1", type: "password_reset" });
    });

    it("issues a different token every time", async () => {
      const first = await service.issue("user-1", "password_reset", 60);
      const second = await service.issue("user-1", "password_reset", 60);

      expect(first).not.toBe(second);
      expect(inserted[0]?.tokenHash).not.toBe(inserted[1]?.tokenHash);
    });
  });

  describe("consume", () => {
    function setup(result: unknown) {
      const calls: Call[] = [];
      const repo = {
        createQueryBuilder: () => recordingBuilder(calls, result),
      };
      return { calls, service: new OneTimeTokenService(repo as never) };
    }

    it("returns the owner of a valid token", async () => {
      const { service } = setup({ raw: [{ userId: "user-7" }] });

      await expect(
        service.consume("raw-token", "password_reset")
      ).resolves.toEqual({ userId: "user-7" });
    });

    it.each([["unknown, expired, used or of another type", { raw: [] }]])(
      "returns null for a token that is %s",
      async (_label, result) => {
        const { service } = setup(result);

        await expect(
          service.consume("raw-token", "password_reset")
        ).resolves.toBeNull();
      }
    );

    it("looks the token up by its hash, never the raw value", async () => {
      const { calls, service } = setup({ raw: [] });

      await service.consume("raw-token", "email_verification");

      const [, , params] = whereClause(calls) ?? [];
      expect(params).toEqual({
        hash: sha256("raw-token"),
        type: "email_verification",
      });
      expect(JSON.stringify(calls)).not.toContain("raw-token");
    });

    it("spends the token in one conditional UPDATE that requires unused and unexpired", async () => {
      const { calls, service } = setup({ raw: [{ userId: "u" }] });

      await service.consume("raw-token", "password_reset");

      const methods = calls.map(([m]) => m);
      expect(methods).toEqual([
        "update",
        "set",
        "where",
        "returning",
        "execute",
      ]);
      expect(calls[0]?.[1]).toBe(OneTimeToken);
      const [, sql] = whereClause(calls) ?? [];
      expect(sql).toContain('"usedAt" IS NULL');
      expect(sql).toContain('"expiresAt" > now()');
    });
  });
});
