import { describe, expect, it } from "vitest";

import { normalizeEmail } from "./normalize-email.js";

describe("normalizeEmail", () => {
  it("trims surrounding whitespace and lower-cases", () => {
    expect(normalizeEmail("  Ada.Lovelace@Example.COM \n")).toBe(
      "ada.lovelace@example.com"
    );
  });

  it("keeps plus-addressing, which identifies a different mailbox", () => {
    expect(normalizeEmail("Ada+Work@example.com")).toBe("ada+work@example.com");
  });
});
