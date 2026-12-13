import { ApiProperty } from "@nestjs/swagger";
import { Expose, plainToInstance } from "class-transformer";

import { USER_ROLE_MAP } from "~/common/constants/mappings.js";

import type { User } from "../entities/user.entity.js";

/** Public representation of a user. Never includes the password hash. */
export class UserResponseDto {
  @ApiProperty({ format: "uuid" })
  @Expose()
  id: string;

  @ApiProperty({ example: "ada@example.com" })
  @Expose()
  email: string;

  @ApiProperty({ example: "Ada Lovelace" })
  @Expose()
  name: string;

  @ApiProperty({ enum: Object.values(USER_ROLE_MAP) })
  @Expose()
  role: keyof typeof USER_ROLE_MAP;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  @Expose()
  emailVerifiedAt: Date | null;

  @ApiProperty()
  @Expose()
  createdAt: Date;

  @ApiProperty()
  @Expose()
  updatedAt: Date;

  static from(user: User): UserResponseDto {
    return plainToInstance(UserResponseDto, user, {
      excludeExtraneousValues: true,
    });
  }
}
