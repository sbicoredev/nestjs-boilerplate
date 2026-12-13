import "reflect-metadata";

import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import { describe, expect, it } from "vitest";

import { paginate } from "./paginated.dto.js";
import { PaginationQueryDto } from "./pagination-query.dto.js";

function parse(query: Record<string, unknown>) {
  const dto = plainToInstance(PaginationQueryDto, query);
  return { dto, errors: validateSync(dto) };
}

describe("PaginationQueryDto", () => {
  it("defaults to page 1, 20 per page, newest first", () => {
    const { dto, errors } = parse({});
    expect(errors).toHaveLength(0);
    expect(dto).toMatchObject({ page: 1, limit: 20, order: "desc" });
    expect(dto.skip).toBe(0);
  });

  it("coerces query-string numbers and computes skip", () => {
    const { dto, errors } = parse({ page: "3", limit: "25" });
    expect(errors).toHaveLength(0);
    expect(dto.skip).toBe(50);
  });

  it.each([
    { page: "0" },
    { page: "-1" },
    { page: "1.5" },
    { limit: "0" },
    { limit: "101" },
    { limit: "abc" },
    { order: "sideways" },
  ])("rejects %j", (query) => {
    expect(parse(query).errors.length).toBeGreaterThan(0);
  });

  it("accepts the maximum page size", () => {
    expect(parse({ limit: "100" }).errors).toHaveLength(0);
  });
});

describe("paginate", () => {
  it("builds the envelope with totalPages rounded up", () => {
    expect(paginate(["a"], 41, { page: 2, limit: 20 })).toEqual({
      data: ["a"],
      meta: { page: 2, limit: 20, total: 41, totalPages: 3 },
    });
  });

  it("reports zero pages for an empty result", () => {
    expect(paginate([], 0, { page: 1, limit: 20 }).meta.totalPages).toBe(0);
  });
});
