import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsOptional } from "class-validator";

import { PaginationQueryDto } from "~/common/dtos/pagination-query.dto.js";

export const USER_SORT_FIELDS = [
  "createdAt",
  "updatedAt",
  "email",
  "name",
] as const;

export class ListUsersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: USER_SORT_FIELDS, default: "createdAt" })
  @IsIn(USER_SORT_FIELDS)
  @IsOptional()
  override sort: (typeof USER_SORT_FIELDS)[number] = "createdAt";
}
