import "reflect-metadata";

import { describe, expect, it } from "vitest";

import { TodoResponseDto } from "./todo-response.dto.js";

const CREATED = "2026-01-02T03:04:05.000Z";
const UPDATED = "2026-02-03T04:05:06.000Z";

const base = {
  id: "0199aaaa-0000-7000-8000-000000000001",
  title: "Write the docs",
  isCompleted: false,
  ownerId: "owner-1",
  deletedAt: null,
};

describe("TodoResponseDto.from", () => {
  it("maps a todo read from the database", () => {
    const dto = TodoResponseDto.from({
      ...base,
      createdAt: new Date(CREATED),
      updatedAt: new Date(UPDATED),
    } as never);

    expect(dto.createdAt).toEqual(new Date(CREATED));
    expect(dto.updatedAt).toEqual(new Date(UPDATED));
  });

  it("turns the ISO strings of a cached todo back into real Dates", () => {
    const dto = TodoResponseDto.from({
      ...base,
      createdAt: CREATED,
      updatedAt: UPDATED,
    });

    expect(dto.createdAt).toBeInstanceOf(Date);
    expect(dto.createdAt.getTime()).toBe(Date.parse(CREATED));
    expect(dto.updatedAt).toBeInstanceOf(Date);
  });

  it("serialises identically whether the todo came from the DB or the cache", () => {
    const fromDb = TodoResponseDto.from({
      ...base,
      createdAt: new Date(CREATED),
      updatedAt: new Date(UPDATED),
    } as never);
    const fromCache = TodoResponseDto.from({
      ...base,
      createdAt: CREATED,
      updatedAt: UPDATED,
    });

    expect(JSON.stringify(fromCache)).toBe(JSON.stringify(fromDb));
  });

  it("exposes only the documented fields", () => {
    const dto = TodoResponseDto.from({
      ...base,
      createdAt: CREATED,
      updatedAt: UPDATED,
    });

    expect(Object.keys(dto).sort()).toEqual(
      ["createdAt", "id", "isCompleted", "title", "updatedAt"].sort()
    );
  });
});
