import { describe, expect, it } from "vitest";

import { generateOpaqueToken, sha256 } from "./token-hash.js";

const OPAQUE_TOKEN = /^[\w-]{43}$/u;

describe("sha256", () => {
  it("is the lowercase hex sha256 digest", () => {
    expect(sha256("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
  });

  it("is deterministic and input-sensitive", () => {
    expect(sha256("token")).toBe(sha256("token"));
    expect(sha256("token")).not.toBe(sha256("Token"));
  });
});

describe("generateOpaqueToken", () => {
  it("returns 43 URL-safe base64 characters (32 random bytes)", () => {
    expect(generateOpaqueToken()).toMatch(OPAQUE_TOKEN);
  });

  it("never repeats", () => {
    const tokens = new Set(
      Array.from({ length: 200 }, () => generateOpaqueToken())
    );
    expect(tokens.size).toBe(200);
  });
});
