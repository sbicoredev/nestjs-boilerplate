import "reflect-metadata";

import { BadRequestException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";

import { UsersController } from "./users.controller.js";

const now = new Date();
const entity = (id: string) => ({
  id,
  email: `${id}@example.com`,
  name: id,
  role: "user",
  passwordHash: "must-never-leak",
  emailVerifiedAt: null,
  createdAt: now,
  updatedAt: now,
  deletedAt: null,
});
const admin = {
  id: "admin-1",
  email: "admin@example.com",
  role: "admin" as const,
};

describe("UsersController", () => {
  it("findAll() maps users to the public DTO (no password hash) and keeps meta", async () => {
    const meta = { page: 1, limit: 20, total: 1, totalPages: 1 };
    const service = {
      findAll: vi.fn().mockResolvedValue({ data: [entity("u1")], meta }),
    };
    const controller = new UsersController(service as never);

    const result = await controller.findAll({} as never);

    expect(result.meta).toBe(meta);
    expect(result.data[0]).not.toHaveProperty("passwordHash");
    expect(result.data[0]).toMatchObject({ id: "u1", email: "u1@example.com" });
  });

  it("findOne() returns the public DTO", async () => {
    const service = { findOneOrFail: vi.fn().mockResolvedValue(entity("u1")) };
    const controller = new UsersController(service as never);
    const result = await controller.findOne("u1");
    expect(result).not.toHaveProperty("passwordHash");
  });

  it("remove() soft-deletes another user", async () => {
    const service = { remove: vi.fn().mockResolvedValue(entity("u1")) };
    const controller = new UsersController(service as never);
    await expect(controller.remove("u1", admin)).resolves.toMatchObject({
      id: "u1",
    });
    expect(service.remove).toHaveBeenCalledWith("u1");
  });

  it("remove() refuses to delete the caller's own account", async () => {
    const service = { remove: vi.fn() };
    const controller = new UsersController(service as never);
    await expect(controller.remove("admin-1", admin)).rejects.toBeInstanceOf(
      BadRequestException
    );
    expect(service.remove).not.toHaveBeenCalled();
  });
});
