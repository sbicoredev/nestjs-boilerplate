// class-transformer's @Type() decorator reads Reflect metadata; NestJS normally
// has this polyfilled globally via its own bootstrap, but standalone unit
// tests need it imported explicitly.
import "reflect-metadata";

import { plainToInstance } from "class-transformer";
import { IsBoolean, IsOptional, validateSync } from "class-validator";
import { describe, expect, it } from "vitest";

import { AsBoolean } from "./as-boolean.decorator.js";

class SampleDto {
  @AsBoolean()
  flag: boolean;
}

class ValidatedDto {
  @IsBoolean()
  @AsBoolean()
  @IsOptional()
  flag?: boolean;
}

function transform(value: unknown): unknown {
  const instance = plainToInstance(SampleDto, { flag: value });
  return instance.flag;
}

function errorsFor(value: unknown) {
  return validateSync(plainToInstance(ValidatedDto, { flag: value }));
}

describe("AsBoolean", () => {
  it('transforms the string "true" to boolean true', () => {
    expect(transform("true")).toBe(true);
  });

  it('transforms the string "TRUE" (mixed case) to boolean true', () => {
    expect(transform("TRUE")).toBe(true);
  });

  it('transforms the string "false" to boolean false', () => {
    expect(transform("false")).toBe(false);
  });

  it.each(["1", "yes", "on", " On "])('reads "%s" as true', (text) => {
    expect(transform(text)).toBe(true);
  });

  it.each(["0", "no", "off", "FALSE"])('reads "%s" as false', (text) => {
    expect(transform(text)).toBe(false);
  });

  it("leaves unrecognised text untouched instead of reading it as false", () => {
    expect(transform("flase")).toBe("flase");
    expect(transform("maybe")).toBe("maybe");
  });

  it("treats an empty or blank string as unset", () => {
    expect(transform("")).toBeUndefined();
    expect(transform("   ")).toBeUndefined();
  });

  it("coerces an actual boolean true to true (the paired @Type(() => String) stringifies it first)", () => {
    expect(transform(true)).toBe(true);
  });

  it("coerces an actual boolean false to false", () => {
    expect(transform(false)).toBe(false);
  });

  it("reads the numbers 1 and 0 like their text forms", () => {
    expect(transform(1)).toBe(true);
    expect(transform(0)).toBe(false);
  });

  it("returns undefined for null", () => {
    expect(transform(null)).toBeUndefined();
  });

  it("returns undefined when the property is missing or explicitly undefined", () => {
    expect(transform(undefined)).toBeUndefined();
  });

  it("makes @IsBoolean() reject unrecognised text", () => {
    expect(errorsFor("flase")).toHaveLength(1);
    expect(errorsFor("true")).toHaveLength(0);
    expect(errorsFor("off")).toHaveLength(0);
    expect(errorsFor(undefined)).toHaveLength(0);
  });
});
