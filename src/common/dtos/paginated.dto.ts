import { applyDecorators, type Type } from "@nestjs/common";
import {
  ApiExtraModels,
  ApiOkResponse,
  ApiProperty,
  getSchemaPath,
} from "@nestjs/swagger";

import type { PaginationQueryDto } from "./pagination-query.dto.js";

export class PaginationMetaDto {
  @ApiProperty({ example: 1 })
  page: number;

  @ApiProperty({ example: 20 })
  limit: number;

  @ApiProperty({ description: "Total rows matching the query.", example: 42 })
  total: number;

  @ApiProperty({ example: 3 })
  totalPages: number;
}

/** Envelope returned by every list endpoint. */
export interface Paginated<T> {
  data: T[];
  meta: PaginationMetaDto;
}

export function paginate<T>(
  data: T[],
  total: number,
  query: Pick<PaginationQueryDto, "page" | "limit">
): Paginated<T> {
  return {
    data,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}

/** Swagger schema for `Paginated<Model>` (`ApiOkResponse` can't express generics). */
export function ApiPaginatedResponse<Model extends Type<unknown>>(
  model: Model
) {
  return applyDecorators(
    ApiExtraModels(PaginationMetaDto, model),
    ApiOkResponse({
      schema: {
        required: ["data", "meta"],
        properties: {
          data: { type: "array", items: { $ref: getSchemaPath(model) } },
          meta: { $ref: getSchemaPath(PaginationMetaDto) },
        },
      },
    })
  );
}
