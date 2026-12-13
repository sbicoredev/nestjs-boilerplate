import { describe, expect, it } from "vitest";

import {
  hashPassword,
  needsRehash,
  verifyAgainstDummy,
  verifyPassword,
} from "./password.js";

describe("password hashing", () => {
  it("produces a self-describing scrypt hash that verifies", async () => {
    const hash = await hashPassword("correct horse battery staple");

    expect(hash.split("$")).toHaveLength(6);
    expect(hash.startsWith("scrypt$32768$8$1$")).toBe(true);
    expect(await verifyPassword("correct horse battery staple", hash)).toBe(
      true
    );
  });

  it("rejects a wrong password", async () => {
    const hash = await hashPassword("right-password-1");
    expect(await verifyPassword("wrong-password-1", hash)).toBe(false);
  });

  it("salts every hash, so equal passwords hash differently", async () => {
    const [a, b] = await Promise.all([
      hashPassword("same-password-1"),
      hashPassword("same-password-1"),
    ]);
    expect(a).not.toBe(b);
  });

  it("returns false (does not throw) for malformed stored hashes", async () => {
    const malformed = [
      "",
      "plaintext",
      "bcrypt$10$abc$def",
      "scrypt$notanumber$8$1$c2FsdA==$aGFzaA==",
      "scrypt$3$8$1$c2FsdA==$aGFzaA==", // N not a power of two
      "scrypt$1073741824$8$1$c2FsdA==$aGFzaA==", // N far above the cap
      "scrypt$32768$8$1$c2FsdA==$aGFzaA==$extra",
    ];
    const results = await Promise.all(
      malformed.map((stored) => verifyPassword("anything", stored))
    );
    expect(results.every((ok) => ok === false)).toBe(true);
  });

  it("refuses to hash-check absurdly long passwords", async () => {
    const hash = await hashPassword("short-password-1");
    expect(await verifyPassword("x".repeat(5000), hash)).toBe(false);
  });

  it("flags hashes made with weaker parameters for rehashing", async () => {
    expect(needsRehash(await hashPassword("fresh-password-1"))).toBe(false);
    expect(needsRehash("scrypt$16384$8$1$c2FsdA==$aGFzaA==")).toBe(true);
    expect(needsRehash("garbage")).toBe(true);
  });

  it("verifyAgainstDummy resolves without revealing anything", async () => {
    await expect(verifyAgainstDummy("whatever")).resolves.toBeUndefined();
  });
});
