import "reflect-metadata";

import { Test, TestingModule } from "@nestjs/testing";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import type { AuthenticatedUser } from "~/common/types.js";

import { ListTodosQueryDto } from "./dto/list-todos-query.dto.js";
import { TodoController } from "./todo.controller.js";
import { TodoService } from "./todo.service.js";

const user: AuthenticatedUser = { id: "user-1", email: "a@b.c", role: "user" };
const now = new Date("2026-01-01T00:00:00Z");
const entity = (id: string) => ({
  id,
  title: `Todo ${id}`,
  isCompleted: false,
  ownerId: "user-1",
  createdAt: now,
  updatedAt: now,
  deletedAt: null,
});

describe("TodoController", () => {
  let controller: TodoController;
  let service: {
    create: Mock;
    findAll: Mock;
    findOne: Mock;
    update: Mock;
    remove: Mock;
  };

  beforeEach(async () => {
    service = {
      create: vi.fn(),
      findAll: vi.fn(),
      findOne: vi.fn(),
      update: vi.fn(),
      remove: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [TodoController],
      providers: [{ provide: TodoService, useValue: service }],
    }).compile();

    controller = module.get<TodoController>(TodoController);
  });

  it("is defined", () => {
    expect(controller).toBeDefined();
  });

  it("create() passes the current user's id and maps to the response DTO (no ownerId/deletedAt leaked)", async () => {
    service.create.mockResolvedValue(entity("1"));

    const result = await controller.create(user, { title: "New todo" });

    expect(service.create).toHaveBeenCalledWith("user-1", {
      title: "New todo",
    });
    expect(result).toEqual({
      id: "1",
      title: "Todo 1",
      isCompleted: false,
      createdAt: now,
      updatedAt: now,
    });
  });

  it("findAll() returns the paginated envelope with mapped items", async () => {
    const query = new ListTodosQueryDto();
    const meta = { page: 1, limit: 20, total: 2, totalPages: 1 };
    service.findAll.mockResolvedValue({
      data: [entity("1"), entity("2")],
      meta,
    });

    const result = await controller.findAll(user, query);

    expect(service.findAll).toHaveBeenCalledWith("user-1", query);
    expect(result.meta).toBe(meta);
    expect(result.data.map((todo) => todo.id)).toEqual(["1", "2"]);
    expect(result.data[0]).not.toHaveProperty("ownerId");
  });

  it("findOne() scopes the lookup to the current user", async () => {
    service.findOne.mockResolvedValue(entity("42"));

    const result = await controller.findOne(user, "42");

    expect(service.findOne).toHaveBeenCalledWith("user-1", "42");
    expect(result.id).toBe("42");
  });

  it("update() returns the updated entity, not a raw TypeORM result", async () => {
    service.update.mockResolvedValue({ ...entity("42"), title: "Updated" });

    const result = await controller.update(user, "42", { title: "Updated" });

    expect(service.update).toHaveBeenCalledWith("user-1", "42", {
      title: "Updated",
    });
    expect(result.title).toBe("Updated");
    expect(result).not.toHaveProperty("affected");
  });

  it("remove() returns the deleted entity", async () => {
    service.remove.mockResolvedValue(entity("42"));

    const result = await controller.remove(user, "42");

    expect(service.remove).toHaveBeenCalledWith("user-1", "42");
    expect(result.id).toBe("42");
  });
});
