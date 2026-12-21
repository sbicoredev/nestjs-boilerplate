import "reflect-metadata";

import { CACHE_MANAGER } from "@nestjs/cache-manager";
import { Test, TestingModule } from "@nestjs/testing";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import { appConfig } from "~/configs/app.config.js";

import { CacheService } from "./cache.service.js";
import { type CacheKey, CacheKeys } from "./constants.js";

describe("CacheService", () => {
  let service: CacheService;
  let cacheManager: {
    get: Mock;
    set: Mock;
    del: Mock;
    wrap: Mock;
  };

  beforeEach(async () => {
    cacheManager = {
      get: vi.fn(),
      set: vi.fn(),
      del: vi.fn(),
      wrap: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CacheService,
        { provide: CACHE_MANAGER, useValue: cacheManager },
        { provide: appConfig.KEY, useValue: { prefix: "nestjs-app" } },
      ],
    }).compile();

    service = module.get<CacheService>(CacheService);
  });

  it("is defined", () => {
    expect(service).toBeDefined();
  });

  describe("get", () => {
    it("builds the cache key from the app prefix and calls cacheManager.get", async () => {
      cacheManager.get.mockResolvedValue({ id: "todo-1" });

      const result = await service.get(CacheKeys.todoDetail("u1", "todo-1"));

      expect(cacheManager.get).toHaveBeenCalledWith(
        "nestjs-app:todo:u1:todo-1"
      );
      expect(result).toEqual({ id: "todo-1" });
    });
  });

  describe("set", () => {
    it("stores the value under the constructed key and returns that key", async () => {
      cacheManager.set.mockResolvedValue(undefined);

      const result = await service.set(
        CacheKeys.todoDetail("u1", "todo-2"),
        { id: "todo-2" },
        { ttl: 5000 }
      );

      expect(cacheManager.set).toHaveBeenCalledWith(
        "nestjs-app:todo:u1:todo-2",
        { id: "todo-2" },
        5000
      );
      expect(result).toEqual({ key: "nestjs-app:todo:u1:todo-2" });
    });

    it("passes undefined ttl through when no options are given", async () => {
      await service.set(CacheKeys.todoDetail("u1", "todo-3"), { id: 1 });

      expect(cacheManager.set).toHaveBeenCalledWith(
        "nestjs-app:todo:u1:todo-3",
        { id: 1 },
        undefined
      );
    });
  });

  describe("del", () => {
    it("deletes the constructed key and returns it", async () => {
      const result = await service.del(CacheKeys.todoDetail("u1", "todo-4"));

      expect(cacheManager.del).toHaveBeenCalledWith(
        "nestjs-app:todo:u1:todo-4"
      );
      expect(result).toEqual({ key: "nestjs-app:todo:u1:todo-4" });
    });
  });

  describe("wrap", () => {
    it("delegates to cacheManager.wrap with the constructed key and callback", async () => {
      const callback = vi.fn().mockResolvedValue({ fresh: true });
      cacheManager.wrap.mockImplementation((_key: string, cb: () => unknown) =>
        cb()
      );

      const result = await service.wrap(
        CacheKeys.todoDetail("u1", "todo-5"),
        callback,
        { ttl: 1000 }
      );

      expect(cacheManager.wrap).toHaveBeenCalledWith(
        "nestjs-app:todo:u1:todo-5",
        expect.any(Function),
        1000
      );
      expect(callback).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ fresh: true });
    });
  });

  describe("fail-open behaviour (cache store errors must never surface)", () => {
    const params: CacheKey = CacheKeys.todoDetail("u1", "t1");

    it("get() reports a miss instead of throwing", async () => {
      cacheManager.get.mockRejectedValue(new Error("redis down"));
      await expect(service.get(params)).resolves.toBeUndefined();
    });

    it("get() normalises a null store value to undefined", async () => {
      cacheManager.get.mockResolvedValue(null);
      await expect(service.get(params)).resolves.toBeUndefined();
    });

    it("set() swallows the error and still returns the key", async () => {
      cacheManager.set.mockRejectedValue(new Error("redis down"));
      await expect(service.set(params, { a: 1 })).resolves.toEqual({
        key: "nestjs-app:todo:u1:t1",
      });
    });

    it("del() swallows the error and still returns the key", async () => {
      cacheManager.del.mockRejectedValue(new Error("redis down"));
      await expect(service.del(params)).resolves.toEqual({
        key: "nestjs-app:todo:u1:t1",
      });
    });

    it("wrap() falls back to the loader when the cache fails before loading", async () => {
      cacheManager.wrap.mockRejectedValue(new Error("redis down"));
      const loader = vi.fn().mockResolvedValue("fresh");

      await expect(service.wrap(params, loader)).resolves.toBe("fresh");
      expect(loader).toHaveBeenCalledTimes(1);
    });

    it("wrap() does not run the loader twice when only the cache write fails", async () => {
      cacheManager.wrap.mockImplementation(
        async (_key: string, cb: () => unknown) => {
          await cb();
          throw new Error("redis set failed");
        }
      );
      const loader = vi.fn().mockResolvedValue("fresh");

      await expect(service.wrap(params, loader)).resolves.toBe("fresh");
      expect(loader).toHaveBeenCalledTimes(1);
    });

    it("wrap() propagates an error thrown by the loader itself", async () => {
      cacheManager.wrap.mockImplementation((_key: string, cb: () => unknown) =>
        cb()
      );
      const loader = vi.fn().mockRejectedValue(new Error("db exploded"));

      await expect(service.wrap(params, loader)).rejects.toThrow("db exploded");
      expect(loader).toHaveBeenCalledTimes(1);
    });
  });
});
