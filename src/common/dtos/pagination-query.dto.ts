import { ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from "class-validator";

export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 20;

export const SORT_ORDERS = ["asc", "desc"] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

/**
 * Query convention for every list endpoint: `?page=1&limit=20&sort=createdAt&order=desc`.
 *
 * `sort` is validated per resource: a feature's query DTO extends this class
 * and re-declares `sort` with `@IsIn([...allowed columns])`, so a client can
 * never sort by (or probe) an arbitrary column.
 */
export class PaginationQueryDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  page: number = 1;

  @ApiPropertyOptional({
    minimum: 1,
    maximum: MAX_PAGE_SIZE,
    default: DEFAULT_PAGE_SIZE,
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  @IsOptional()
  limit: number = DEFAULT_PAGE_SIZE;

  @ApiPropertyOptional({
    description: "Field to sort by.",
    example: "createdAt",
  })
  @IsString()
  @IsOptional()
  sort?: string;

  @ApiPropertyOptional({ enum: SORT_ORDERS, default: "desc" })
  @IsIn(SORT_ORDERS)
  @IsOptional()
  order: SortOrder = "desc";

  get skip(): number {
    return (this.page - 1) * this.limit;
  }
}
