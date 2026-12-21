import { Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";

import { type Paginated, paginate } from "~/common/dtos/paginated.dto.js";
import { paginationOrder } from "~/common/dtos/pagination-query.dto.js";
import { CacheService } from "~/core/cache/cache.service.js";
import { CacheKeys } from "~/core/cache/constants.js";
import type { Cached } from "~/core/cache/serialized.type.js";

import type { CreateTodoDto } from "./dto/create-todo.dto.js";
import type { ListTodosQueryDto } from "./dto/list-todos-query.dto.js";
import type { UpdateTodoDto } from "./dto/update-todo.dto.js";
import { Todo } from "./entities/todo.entity.js";
import { todoErrors } from "./todo-errors.js";

/**
 * Todos belong to a user: every method takes the owner's id and only ever
 * sees that owner's rows. Someone else's todo is indistinguishable from a
 * missing one (404), so ids can't be probed.
 *
 * Caching: only the detail view is cached (per owner + id) and invalidated
 * on every write. Lists are not cached — page/sort/filter combinations
 * can't be invalidated by key — and are always bounded by pagination.
 */
@Injectable()
export class TodoService {
  constructor(
    @InjectRepository(Todo) private readonly todoRepository: Repository<Todo>,
    private readonly cacheService: CacheService
  ) {}

  create(ownerId: string, createTodoDto: CreateTodoDto): Promise<Todo> {
    const todo = this.todoRepository.create({
      title: createTodoDto.title,
      isCompleted: false,
      ownerId,
    });
    return this.todoRepository.save(todo);
  }

  async findAll(
    ownerId: string,
    query: ListTodosQueryDto
  ): Promise<Paginated<Todo>> {
    const [todos, total] = await this.todoRepository.findAndCount({
      where: {
        ownerId,
        ...(query.isCompleted === undefined
          ? {}
          : { isCompleted: query.isCompleted }),
      },
      order: paginationOrder(query),
      skip: query.skip,
      take: query.limit,
    });
    return paginate(todos, total, query);
  }

  findOne(ownerId: string, id: string): Promise<Cached<Todo>> {
    return this.cacheService.wrap(CacheKeys.todoDetail(ownerId, id), () =>
      this.findOneOrFail(ownerId, id)
    );
  }

  async update(
    ownerId: string,
    id: string,
    updateTodoDto: UpdateTodoDto
  ): Promise<Todo> {
    const todo = await this.findOneOrFail(ownerId, id);

    // An empty PATCH body is a valid no-op, not an error.
    const changes: Partial<Pick<Todo, "title" | "isCompleted">> = {};
    if (updateTodoDto.title !== undefined) {
      changes.title = updateTodoDto.title;
    }
    if (updateTodoDto.isCompleted !== undefined) {
      changes.isCompleted = updateTodoDto.isCompleted;
    }
    if (Object.keys(changes).length === 0) {
      return todo;
    }

    const saved = await this.todoRepository.save(Object.assign(todo, changes));
    await this.invalidate(ownerId, id);
    return saved;
  }

  /** Soft-deletes the todo and returns it. */
  async remove(ownerId: string, id: string): Promise<Todo> {
    const todo = await this.findOneOrFail(ownerId, id);
    await this.todoRepository.softRemove(todo);
    await this.invalidate(ownerId, id);
    return todo;
  }

  private async findOneOrFail(ownerId: string, id: string): Promise<Todo> {
    const todo = await this.todoRepository.findOneBy({ id, ownerId });
    if (!todo) {
      throw new NotFoundException(todoErrors.notFound(id));
    }
    return todo;
  }

  private invalidate(ownerId: string, id: string) {
    return this.cacheService.del(CacheKeys.todoDetail(ownerId, id));
  }
}
