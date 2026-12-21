import "reflect-metadata";

import { type ClassConstructor, plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import { describe, expect, it } from "vitest";

import { ListTodosQueryDto } from "~/modules/todo/dto/list-todos-query.dto.js";
import { ListUsersQueryDto } from "~/modules/users/dto/list-users-query.dto.js";

import { paginate } from "./paginated.dto.js";
import {
  MAX_PAGE,
  PaginationQueryDto,
  paginationOrder,
} from "./pagination-query.dto.js";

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
    { page: String(MAX_PAGE + 1) },
    { page: "1e21" },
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

  it("accepts the deepest allowed page", () => {
    expect(parse({ page: String(MAX_PAGE) }).errors).toHaveLength(0);
  });

  it("has no sort of its own, so `sort` is rejected unless a resource whitelists it", () => {
    expect(parse({}).dto).not.toHaveProperty("sort");
  });
});

function describeSortWhitelist(
  name: string,
  Dto: ClassConstructor<{ sort: string }>,
  allowed: string
) {
  describe(`${name} sort whitelist`, () => {
    const errorsFor = (query: Record<string, unknown>) =>
      validateSync(plainToInstance(Dto, query));

    it("sorts by createdAt by default", () => {
      expect(plainToInstance(Dto, {}).sort).toBe("createdAt");
    });

    it("accepts a whitelisted column", () => {
      expect(errorsFor({ sort: allowed })).toHaveLength(0);
    });

    it.each(["passwordHash", "deletedAt", "id; DROP TABLE users", ""])(
      "rejects %j",
      (sort) => {
        expect(errorsFor({ sort }).length).toBeGreaterThan(0);
      }
    );
  });
}

describeSortWhitelist("ListTodosQueryDto", ListTodosQueryDto, "title");
describeSortWhitelist("ListUsersQueryDto", ListUsersQueryDto, "email");

describe("paginationOrder", () => {
  it("orders by the requested column, then by id in the same direction", () => {
    expect(paginationOrder({ sort: "title", order: "asc" })).toEqual({
      title: "asc",
      id: "asc",
    });
    expect(
      Object.keys(paginationOrder({ sort: "title", order: "desc" }))
    ).toEqual(["title", "id"]);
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
