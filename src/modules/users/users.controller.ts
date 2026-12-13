import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOkResponse, ApiTags } from "@nestjs/swagger";

import { ApiCommonErrors } from "~/common/decorators/api-common-errors.decorator.js";
import { CurrentUser } from "~/common/decorators/current-user.decorator.js";
import { Roles } from "~/common/decorators/roles.decorator.js";
import {
  ApiPaginatedResponse,
  type Paginated,
} from "~/common/dtos/paginated.dto.js";
import type { AuthenticatedUser } from "~/common/types.js";

import { ListUsersQueryDto } from "./dto/list-users-query.dto.js";
import { UserResponseDto } from "./dto/user-response.dto.js";
import { UsersService } from "./users.service.js";
import { usersErrors } from "./users-errors.js";

@ApiTags("users")
@ApiBearerAuth("accessToken")
@ApiCommonErrors()
@Roles("admin")
@Controller("users")
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @ApiPaginatedResponse(UserResponseDto)
  async findAll(
    @Query() query: ListUsersQueryDto
  ): Promise<Paginated<UserResponseDto>> {
    const { data, meta } = await this.usersService.findAll(query);
    return { data: data.map((user) => UserResponseDto.from(user)), meta };
  }

  @Get(":id")
  @ApiOkResponse({ type: UserResponseDto })
  async findOne(
    @Param("id", ParseUUIDPipe) id: string
  ): Promise<UserResponseDto> {
    return UserResponseDto.from(await this.usersService.findOneOrFail(id));
  }

  @Delete(":id")
  @ApiOkResponse({ type: UserResponseDto })
  async remove(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() currentUser: AuthenticatedUser
  ): Promise<UserResponseDto> {
    if (id === currentUser.id) {
      throw new BadRequestException(usersErrors.cannotDeleteSelf());
    }
    return UserResponseDto.from(await this.usersService.remove(id));
  }
}
