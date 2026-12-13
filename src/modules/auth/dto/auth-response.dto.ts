import { ApiProperty } from "@nestjs/swagger";

import { UserResponseDto } from "~/modules/users/dto/user-response.dto.js";

export class AuthTokensResponseDto {
  @ApiProperty({
    description: "Short-lived JWT; send as `Authorization: Bearer`.",
  })
  accessToken: string;

  @ApiProperty({ description: "Single-use; exchange at POST /auth/refresh." })
  refreshToken: string;

  @ApiProperty({ example: "Bearer" })
  tokenType: "Bearer";

  @ApiProperty({
    description: "Access token lifetime in seconds.",
    example: 900,
  })
  expiresIn: number;
}

export class LoginResponseDto extends AuthTokensResponseDto {
  @ApiProperty({ type: UserResponseDto })
  user: UserResponseDto;
}
