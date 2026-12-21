import "reflect-metadata";

import { ConflictException, NotFoundException } from "@nestjs/common";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import { ListUsersQueryDto } from "./dto/list-users-query.dto.js";
import { UsersService } from "./users.service.js";

describe("UsersService", () => {
  let repo: Record<
    | "create"
    | "save"
    | "findOneBy"
    | "findAndCount"
    | "update"
    | "softRemove"
    | "createQueryBuilder",
    Mock
  >;
  let service: UsersService;

  beforeEach(() => {
    repo = {
      create: vi.fn((entity) => entity),
      save: vi.fn((entity) => Promise.resolve({ id: "u1", ...entity })),
      findOneBy: vi.fn(),
      findAndCount: vi.fn(),
      update: vi.fn(),
      softRemove: vi.fn(),
      createQueryBuilder: vi.fn(),
    };
    service = new UsersService(repo as never);
  });

  it("create() normalises the email, trims the name and defaults to an unverified 'user'", async () => {
    await service.create({
      email: "  Ada@Example.COM ",
      name: " Ada ",
      passwordHash: "h",
    });

    expect(repo.create).toHaveBeenCalledWith({
      email: "ada@example.com",
      name: "Ada",
      passwordHash: "h",
      role: "user",
      emailVerifiedAt: null,
    });
  });

  it("create() can create a verified admin (used by the seed)", async () => {
    await service.create({
      email: "a@b.c",
      name: "A",
      passwordHash: "h",
      role: "admin",
      emailVerified: true,
    });
    const arg = repo.create.mock.calls[0]?.[0];
    expect(arg.role).toBe("admin");
    expect(arg.emailVerifiedAt).toBeInstanceOf(Date);
  });

  it("create() maps a unique-violation to 409 auth.email_taken", async () => {
    repo.save.mockRejectedValue({ driverError: { code: "23505" } });
    await expect(
      service.create({ email: "a@b.c", name: "A", passwordHash: "h" })
    ).rejects.toMatchObject({
      constructor: ConflictException,
      response: {
        code: "auth.email_taken",
        message: "An account with this email address already exists",
      },
    });
  });

  it("create() rethrows unrelated errors", async () => {
    repo.save.mockRejectedValue(new Error("connection lost"));
    await expect(
      service.create({ email: "a@b.c", name: "A", passwordHash: "h" })
    ).rejects.toThrow("connection lost");
  });

  it("findByEmail() looks up the normalised address", async () => {
    await service.findByEmail(" ADA@example.com ");
    expect(repo.findOneBy).toHaveBeenCalledWith({ email: "ada@example.com" });
  });

  it("findByEmailWithPasswordHash() explicitly selects the hidden hash column", async () => {
    const qb = {
      addSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      getOne: vi.fn().mockResolvedValue({ id: "u1" }),
    };
    repo.createQueryBuilder.mockReturnValue(qb);

    await expect(
      service.findByEmailWithPasswordHash("ADA@example.com")
    ).resolves.toEqual({
      id: "u1",
    });
    expect(qb.addSelect).toHaveBeenCalledWith("user.passwordHash");
    expect(qb.where).toHaveBeenCalledWith("user.email = :email", {
      email: "ada@example.com",
    });
  });

  it("markEmailVerified() and updatePasswordHash() issue targeted updates", async () => {
    await service.markEmailVerified("u1");
    await service.updatePasswordHash("u1", "newhash");
    expect(repo.update).toHaveBeenNthCalledWith(
      1,
      { id: "u1" },
      { emailVerifiedAt: expect.any(Date) }
    );
    expect(repo.update).toHaveBeenNthCalledWith(
      2,
      { id: "u1" },
      { passwordHash: "newhash" }
    );
  });

  it("findAll() paginates with a validated sort", async () => {
    repo.findAndCount.mockResolvedValue([[{ id: "u1" }], 1]);
    const query = Object.assign(new ListUsersQueryDto(), {
      page: 2,
      limit: 5,
      sort: "email" as const,
      order: "asc" as const,
    });

    const result = await service.findAll(query);

    expect(repo.findAndCount).toHaveBeenCalledWith({
      order: { email: "asc", id: "asc" },
      skip: 5,
      take: 5,
    });
    expect(result.meta).toEqual({ page: 2, limit: 5, total: 1, totalPages: 1 });
  });

  it("remove() soft-removes and returns the user; 404 when missing", async () => {
    const found = { id: "u1" };
    repo.findOneBy.mockResolvedValueOnce(found);
    await expect(service.remove("u1")).resolves.toBe(found);
    expect(repo.softRemove).toHaveBeenCalledWith(found);

    repo.findOneBy.mockResolvedValueOnce(null);
    await expect(service.remove("missing")).rejects.toBeInstanceOf(
      NotFoundException
    );
  });
});
