import { describe, expectTypeOf, it } from "vitest";

import type { Cached, Serialized } from "./serialized.type.js";

// These assertions are checked by `tsc` (pnpm typecheck), not at runtime.
describe("Serialized / Cached", () => {
  it("turns Dates into strings, at any depth and inside arrays", () => {
    expectTypeOf<Serialized<{ at: Date }>>().toEqualTypeOf<{ at: string }>();
    expectTypeOf<Serialized<{ nested: { at: Date | null } }>>().toEqualTypeOf<{
      nested: { at: string | null };
    }>();
    expectTypeOf<Serialized<{ list: Date[] }>>().toEqualTypeOf<{
      list: string[];
    }>();
  });

  it("leaves other values alone", () => {
    expectTypeOf<
      Serialized<{ n: number; s: string; b: boolean }>
    >().toEqualTypeOf<{
      n: number;
      s: string;
      b: boolean;
    }>();
  });

  it("Cached is the original on a miss or the serialized form on a hit", () => {
    expectTypeOf<Cached<{ at: Date }>>().toEqualTypeOf<
      { at: Date } | { at: string }
    >();
  });

  it("does not let a cached value be used as a Date", () => {
    // @ts-expect-error a cached read can hold a string, which has no getTime()
    const read = (value: Cached<{ at: Date }>) => value.at.getTime();
    expectTypeOf(read).toBeFunction();
  });
});
