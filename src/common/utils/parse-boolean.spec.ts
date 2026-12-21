import { describe, expect, it } from "vitest";

import { parseBoolean, readBooleanEnv } from "./parse-boolean.js";

const NAMES_THE_VARIABLE = /DB_ENABLE_SSL must be one of/u;

describe("parseBoolean", () => {
  it.each(["true", "TRUE", "1", "yes", "on", "  true  "])(
    "parses %j as true",
    (text) => {
      expect(parseBoolean(text)).toBe(true);
    }
  );

  it.each(["false", "False", "0", "no", "off"])(
    "parses %j as false",
    (text) => {
      expect(parseBoolean(text)).toBe(false);
    }
  );

  it.each(["", "  ", "flase", "enabled", "2", "null"])(
    "returns undefined for %j",
    (text) => {
      expect(parseBoolean(text)).toBeUndefined();
    }
  );
});

describe("readBooleanEnv", () => {
  it("falls back when the variable is unset or empty", () => {
    expect(readBooleanEnv({}, "FLAG", true)).toBe(true);
    expect(readBooleanEnv({}, "FLAG", false)).toBe(false);
    expect(readBooleanEnv({ FLAG: "" }, "FLAG", true)).toBe(true);
  });

  it("returns the parsed value when set", () => {
    expect(readBooleanEnv({ FLAG: "off" }, "FLAG", true)).toBe(false);
    expect(readBooleanEnv({ FLAG: "1" }, "FLAG", false)).toBe(true);
  });

  it("throws on a value it cannot read, naming the variable", () => {
    expect(() =>
      readBooleanEnv({ DB_ENABLE_SSL: "flase" }, "DB_ENABLE_SSL", true)
    ).toThrow(NAMES_THE_VARIABLE);
  });
});
