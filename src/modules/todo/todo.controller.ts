import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";

import { ApiCommonErrors } from "~/common/decorators/api-common-errors.decorator.js";
import { CurrentUser } from "~/common/decorators/current-user.decorator.js";
import {
  ApiPaginatedResponse,
  type Paginated,
} from "~/common/dtos/paginated.dto.js";
import type { AuthenticatedUser } from "~/common/types.js";

import { CreateTodoDto } from "./dto/create-todo.dto.js";
import { ListTodosQueryDto } from "./dto/list-todos-query.dto.js";
import { TodoResponseDto } from "./dto/todo-response.dto.js";
import { UpdateTodoDto } from "./dto/update-todo.dto.js";
import { TodoService } from "./todo.service.js";

@ApiTags("todos")
@ApiBearerAuth("accessToken")
@ApiResponse({ status: 401, description: "Unauthorized" })
@ApiCommonErrors()
@Controller("todos")
export class TodoController {
  constructor(private readonly todoService: TodoService) {}

  @Post()
  @ApiCreatedResponse({ type: TodoResponseDto })
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() createTodoDto: CreateTodoDto
  ): Promise<TodoResponseDto> {
    return TodoResponseDto.from(
      await this.todoService.create(user.id, createTodoDto)
    );
  }

  @Get()
  @ApiPaginatedResponse(TodoResponseDto)
  async findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListTodosQueryDto
  ): Promise<Paginated<TodoResponseDto>> {
    const { data, meta } = await this.todoService.findAll(user.id, query);
    return { data: data.map((todo) => TodoResponseDto.from(todo)), meta };
  }

  @Get(":id")
  @ApiOkResponse({ type: TodoResponseDto })
  async findOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string
  ): Promise<TodoResponseDto> {
    return TodoResponseDto.from(await this.todoService.findOne(user.id, id));
  }

  @Patch(":id")
  @ApiOkResponse({ type: TodoResponseDto })
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() updateTodoDto: UpdateTodoDto
  ): Promise<TodoResponseDto> {
    return TodoResponseDto.from(
      await this.todoService.update(user.id, id, updateTodoDto)
    );
  }

  @Delete(":id")
  @ApiOkResponse({ type: TodoResponseDto, description: "The deleted todo." })
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string
  ): Promise<TodoResponseDto> {
    return TodoResponseDto.from(await this.todoService.remove(user.id, id));
  }
}
