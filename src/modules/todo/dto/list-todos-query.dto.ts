import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsBoolean, IsIn, IsOptional } from "class-validator";

import { AsBoolean } from "~/common/decorators/as-boolean.decorator.js";
import { PaginationQueryDto } from "~/common/dtos/pagination-query.dto.js";

export const TODO_SORT_FIELDS = [
  "createdAt",
  "updatedAt",
  "title",
  "isCompleted",
] as const;

export class ListTodosQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: TODO_SORT_FIELDS, default: "createdAt" })
  @IsIn(TODO_SORT_FIELDS)
  @IsOptional()
  override sort: (typeof TODO_SORT_FIELDS)[number] = "createdAt";

  @ApiPropertyOptional({ description: "Only todos that are (not) completed." })
  @IsBoolean()
  @AsBoolean()
  @IsOptional()
  isCompleted?: boolean;
}
