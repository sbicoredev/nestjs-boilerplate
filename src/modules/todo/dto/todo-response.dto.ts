import { ApiProperty } from "@nestjs/swagger";
import { Expose, plainToInstance } from "class-transformer";

import type { Cached } from "~/core/cache/serialized.type.js";

import type { Todo } from "../entities/todo.entity.js";

export class TodoResponseDto {
  @ApiProperty({ format: "uuid" })
  @Expose()
  id: string;

  @ApiProperty({ example: "Write the docs" })
  @Expose()
  title: string;

  @ApiProperty()
  @Expose()
  isCompleted: boolean;

  @ApiProperty()
  @Expose()
  createdAt: Date;

  @ApiProperty()
  @Expose()
  updatedAt: Date;

  /**
   * Accepts a todo straight from the database or one read back from the cache,
   * where the dates are ISO strings. Either way the DTO holds real `Date`s.
   */
  static from(todo: Cached<Todo>): TodoResponseDto {
    const dto = plainToInstance(TodoResponseDto, todo, {
      excludeExtraneousValues: true,
    });
    dto.createdAt = new Date(todo.createdAt);
    dto.updatedAt = new Date(todo.updatedAt);
    return dto;
  }
}
