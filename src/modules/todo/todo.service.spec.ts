import "reflect-metadata";

import { NotFoundException } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { getRepositoryToken } from "@nestjs/typeorm";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import { CacheService } from "~/core/cache/cache.service.js";
import { CacheKeys } from "~/core/cache/constants.js";

import { ListTodosQueryDto } from "./dto/list-todos-query.dto.js";
import { Todo } from "./entities/todo.entity.js";
import { TodoService } from "./todo.service.js";

const OWNER = "owner-1";

describe("TodoService", () => {
  let service: TodoService;
  let todoRepository: {
    create: Mock;
    save: Mock;
    findAndCount: Mock;
    findOneBy: Mock;
    softRemove: Mock;
  };
  let cacheService: { del: Mock; wrap: Mock };

  beforeEach(async () => {
    todoRepository = {
      create: vi.fn((entity) => entity),
      save: vi.fn((entity) => Promise.resolve(entity)),
      findAndCount: vi.fn(),
      findOneBy: vi.fn(),
      softRemove: vi.fn((entity) => Promise.resolve(entity)),
    };
    cacheService = {
      del: vi.fn(),
      wrap: vi.fn((_params, loader: () => unknown) => loader()),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TodoService,
        { provide: getRepositoryToken(Todo), useValue: todoRepository },
        { provide: CacheService, useValue: cacheService },
      ],
    }).compile();

    service = module.get<TodoService>(TodoService);
  });

  describe("create", () => {
    it("creates an uncompleted todo owned by the user (id/timestamps come from the entity layer)", async () => {
      const result = await service.create(OWNER, { title: "Write tests" });

      expect(todoRepository.create).toHaveBeenCalledWith({
        title: "Write tests",
        isCompleted: false,
        ownerId: OWNER,
      });
      expect(todoRepository.save).toHaveBeenCalledTimes(1);
      expect(result.title).toBe("Write tests");
    });
  });

  describe("findAll", () => {
    function query(overrides: Partial<ListTodosQueryDto> = {}) {
      return Object.assign(new ListTodosQueryDto(), overrides);
    }

    it("returns a bounded page scoped to the owner, with pagination meta", async () => {
      todoRepository.findAndCount.mockResolvedValue([[{ id: "1" }], 41]);

      const result = await service.findAll(
        OWNER,
        query({ page: 3, limit: 10, sort: "title", order: "asc" })
      );

      expect(todoRepository.findAndCount).toHaveBeenCalledWith({
        where: { ownerId: OWNER },
        order: { title: "asc", id: "asc" },
        skip: 20,
        take: 10,
      });
      expect(result).toEqual({
        data: [{ id: "1" }],
        meta: { page: 3, limit: 10, total: 41, totalPages: 5 },
      });
    });

    it("adds the isCompleted filter only when it was provided (including false)", async () => {
      todoRepository.findAndCount.mockResolvedValue([[], 0]);

      await service.findAll(OWNER, query({ isCompleted: false }));

      expect(todoRepository.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { ownerId: OWNER, isCompleted: false },
        })
      );
    });

    it("is never cached (lists can't be invalidated by key)", async () => {
      todoRepository.findAndCount.mockResolvedValue([[], 0]);
      await service.findAll(OWNER, query());
      expect(cacheService.wrap).not.toHaveBeenCalled();
    });
  });

  describe("findOne", () => {
    it("loads through the per-owner detail cache", async () => {
      const found = { id: "abc", title: "Found" };
      todoRepository.findOneBy.mockResolvedValue(found);

      const result = await service.findOne(OWNER, "abc");

      expect(cacheService.wrap).toHaveBeenCalledWith(
        CacheKeys.todoDetail(OWNER, "abc"),
        expect.any(Function)
      );
      expect(todoRepository.findOneBy).toHaveBeenCalledWith({
        id: "abc",
        ownerId: OWNER,
      });
      expect(result).toBe(found);
    });

    it("throws NotFoundException for a missing (or someone else's) todo", async () => {
      todoRepository.findOneBy.mockResolvedValue(null);

      await expect(service.findOne(OWNER, "missing")).rejects.toThrow(
        NotFoundException
      );
    });
  });

  describe("update", () => {
    it("applies only the provided fields, saves and returns the entity", async () => {
      const existing = { id: "abc", title: "Old", isCompleted: false };
      todoRepository.findOneBy.mockResolvedValue(existing);

      const result = await service.update(OWNER, "abc", { isCompleted: true });

      expect(todoRepository.save).toHaveBeenCalledWith({
        id: "abc",
        title: "Old",
        isCompleted: true,
      });
      expect(result).toMatchObject({ title: "Old", isCompleted: true });
      expect(cacheService.del).toHaveBeenCalledWith(
        CacheKeys.todoDetail(OWNER, "abc")
      );
    });

    it("treats an empty body as a no-op: no write, no invalidation, no error", async () => {
      const existing = { id: "abc", title: "Old", isCompleted: false };
      todoRepository.findOneBy.mockResolvedValue(existing);

      const result = await service.update(OWNER, "abc", {});

      expect(result).toBe(existing);
      expect(todoRepository.save).not.toHaveBeenCalled();
      expect(cacheService.del).not.toHaveBeenCalled();
    });

    it("throws NotFoundException for a missing id", async () => {
      todoRepository.findOneBy.mockResolvedValue(null);

      await expect(
        service.update(OWNER, "missing", { title: "x" })
      ).rejects.toThrow(NotFoundException);
      expect(todoRepository.save).not.toHaveBeenCalled();
    });
  });

  describe("remove", () => {
    it("soft-removes the todo, invalidates its cache entry and returns it", async () => {
      const existing = { id: "abc", title: "Bye" };
      todoRepository.findOneBy.mockResolvedValue(existing);

      const result = await service.remove(OWNER, "abc");

      expect(todoRepository.softRemove).toHaveBeenCalledWith(existing);
      expect(cacheService.del).toHaveBeenCalledWith(
        CacheKeys.todoDetail(OWNER, "abc")
      );
      expect(result).toBe(existing);
    });

    it("throws NotFoundException for a missing id without touching the cache", async () => {
      todoRepository.findOneBy.mockResolvedValue(null);

      await expect(service.remove(OWNER, "missing")).rejects.toThrow(
        NotFoundException
      );
      expect(cacheService.del).not.toHaveBeenCalled();
    });
  });
});
