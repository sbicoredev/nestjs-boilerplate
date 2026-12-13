import "reflect-metadata";

import { describe, expect, it } from "vitest";

import { BaseEntity } from "./base.entity.js";

class Thing extends BaseEntity {}

const UUID_V7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

describe("BaseEntity", () => {
  it("assigns a uuidv7 id on insert when none is set", () => {
    const thing = new Thing();
    (thing as unknown as { assignId: () => void }).assignId();
    expect(thing.id).toMatch(UUID_V7);
  });

  it("keeps an id that was set explicitly", () => {
    const thing = new Thing();
    thing.id = "fixed";
    (thing as unknown as { assignId: () => void }).assignId();
    expect(thing.id).toBe("fixed");
  });
});
