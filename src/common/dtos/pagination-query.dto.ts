import { ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, Max, Min } from "class-validator";

export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 20;
/**
 * Deepest page a client may ask for. OFFSET pagination reads and discards
 * every skipped row, and a huge page number overflows the database's OFFSET
 * type, which would surface as a 500. Clients needing more should filter.
 */
export const MAX_PAGE = 10_000;

export const SORT_ORDERS = ["asc", "desc"] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

/**
 * Query convention for every list endpoint: `?page=1&limit=20&sort=createdAt&order=desc`.
 *
 * This class deliberately has no `sort`. Each feature's query DTO extends it
 * and declares its own, validated with `@IsIn([...allowed columns])`, so a
 * client can never sort by (or probe) an arbitrary column, and a DTO that
 * forgets to declare one cannot be passed to `paginationOrder()`.
 */
export class PaginationQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: MAX_PAGE, default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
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

  @ApiPropertyOptional({ enum: SORT_ORDERS, default: "desc" })
  @IsIn(SORT_ORDERS)
  @IsOptional()
  order: SortOrder = "desc";

  get skip(): number {
    return (this.page - 1) * this.limit;
  }
}

/**
 * The `order` option for a list query: the requested column, then `id` in the
 * same direction. Without the tiebreaker, rows that share a sort value (every
 * incomplete todo when sorting by `isCompleted`) come back in an unspecified
 * order, so consecutive pages can repeat or skip rows. Ids are uuidv7, so they
 * also break ties by creation time.
 */
export function paginationOrder(query: {
  sort: string;
  order: SortOrder;
}): Record<string, SortOrder> {
  return { [query.sort]: query.order, id: query.order };
}
