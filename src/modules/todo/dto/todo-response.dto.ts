import { ApiProperty } from "@nestjs/swagger";
import { Expose, plainToInstance } from "class-transformer";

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

  static from(todo: Todo): TodoResponseDto {
    return plainToInstance(TodoResponseDto, todo, {
      excludeExtraneousValues: true,
    });
  }
}
