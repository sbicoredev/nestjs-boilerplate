import { ApiProperty } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  IsEmail,
  IsNotEmpty,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";

import { normalizeEmail } from "~/common/utils/normalize-email.js";

/** scrypt cost grows with input length; also a cheap DoS bound. */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

const trimString = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;
const normalizeEmailValue = ({ value }: { value: unknown }) =>
  typeof value === "string" ? normalizeEmail(value) : value;

export class RegisterDto {
  @ApiProperty({ example: "ada@example.com" })
  @Transform(normalizeEmailValue)
  @IsEmail()
  @MaxLength(320)
  email: string;

  @ApiProperty({
    minLength: PASSWORD_MIN_LENGTH,
    maxLength: PASSWORD_MAX_LENGTH,
  })
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH)
  @MaxLength(PASSWORD_MAX_LENGTH)
  password: string;

  @ApiProperty({ example: "Ada Lovelace", maxLength: 100 })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;
}

export class LoginDto {
  @ApiProperty({ example: "ada@example.com" })
  @Transform(normalizeEmailValue)
  @IsEmail()
  @MaxLength(320)
  email: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(PASSWORD_MAX_LENGTH)
  password: string;
}

export class RefreshTokenDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  refreshToken: string;
}

export class TokenDto {
  @ApiProperty({ description: "The one-time token from the emailed link." })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  token: string;
}

export class ForgotPasswordDto {
  @ApiProperty({ example: "ada@example.com" })
  @Transform(normalizeEmailValue)
  @IsEmail()
  @MaxLength(320)
  email: string;
}

export class ResetPasswordDto extends TokenDto {
  @ApiProperty({
    minLength: PASSWORD_MIN_LENGTH,
    maxLength: PASSWORD_MAX_LENGTH,
  })
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH)
  @MaxLength(PASSWORD_MAX_LENGTH)
  password: string;
}
