import "reflect-metadata";

import { describe, expect, it, vi } from "vitest";

import { seedAdmin } from "./seed-admin.js";

function fakeDataSource(existing: { id: string; role: string } | null) {
  const repo = {
    findOneBy: vi.fn().mockResolvedValue(existing),
    update: vi.fn(),
    create: vi.fn((entity) => entity),
    save: vi.fn(),
  };
  return { dataSource: { getRepository: () => repo } as never, repo };
}

const input = {
  email: " Admin@Example.com ",
  password: "a-long-enough-password",
  name: "Admin",
};

const MIN_LENGTH_ERROR = /at least 10/u;

describe("seedAdmin", () => {
  it("creates a verified admin with a hashed password when none exists", async () => {
    const { dataSource, repo } = fakeDataSource(null);

    await expect(seedAdmin(dataSource, input)).resolves.toBe("created");

    const created = repo.create.mock.calls[0]?.[0];
    expect(created).toMatchObject({
      email: "admin@example.com",
      role: "admin",
      name: "Admin",
    });
    expect(created.emailVerifiedAt).toBeInstanceOf(Date);
    expect(created.passwordHash.startsWith("scrypt$")).toBe(true);
    expect(created.passwordHash).not.toContain(input.password);
  });

  it("promotes an existing non-admin without touching their password", async () => {
    const { dataSource, repo } = fakeDataSource({ id: "u1", role: "user" });
    await expect(seedAdmin(dataSource, input)).resolves.toBe("promoted");
    expect(repo.update).toHaveBeenCalledWith({ id: "u1" }, { role: "admin" });
    expect(repo.save).not.toHaveBeenCalled();
  });

  it("is idempotent for an existing admin", async () => {
    const { dataSource, repo } = fakeDataSource({ id: "u1", role: "admin" });
    await expect(seedAdmin(dataSource, input)).resolves.toBe("unchanged");
    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
  });

  it("refuses a short password", async () => {
    const { dataSource } = fakeDataSource(null);
    await expect(
      seedAdmin(dataSource, { ...input, password: "short" })
    ).rejects.toThrow(MIN_LENGTH_ERROR);
  });
});
