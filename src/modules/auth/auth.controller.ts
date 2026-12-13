import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { seconds, Throttle } from "@nestjs/throttler";

import { ApiCommonErrors } from "~/common/decorators/api-common-errors.decorator.js";
import { CurrentUser } from "~/common/decorators/current-user.decorator.js";
import { Public } from "~/common/decorators/public.decorator.js";
import type { AuthenticatedUser } from "~/common/types.js";
import { UserResponseDto } from "~/modules/users/dto/user-response.dto.js";

import { AuthService } from "./auth.service.js";
import {
  ForgotPasswordDto,
  LoginDto,
  RefreshTokenDto,
  RegisterDto,
  ResetPasswordDto,
  TokenDto,
} from "./dto/auth.dto.js";
import { LoginResponseDto } from "./dto/auth-response.dto.js";

/** Credential endpoints are brute-force targets: far stricter than the global limit. */
const AUTH_THROTTLE = { default: { limit: 10, ttl: seconds(60) } };

@ApiTags("auth")
@ApiCommonErrors()
@ApiResponse({ status: 401, description: "Unauthorized" })
@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post("register")
  @ApiCreatedResponse({ type: UserResponseDto })
  async register(@Body() dto: RegisterDto): Promise<UserResponseDto> {
    return UserResponseDto.from(await this.authService.register(dto));
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post("login")
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: LoginResponseDto })
  async login(@Body() dto: LoginDto): Promise<LoginResponseDto> {
    const { tokens, user } = await this.authService.login(dto);
    return { ...tokens, user: UserResponseDto.from(user) };
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: LoginResponseDto })
  async refresh(@Body() dto: RefreshTokenDto): Promise<LoginResponseDto> {
    const { pair, user } = await this.authService.refresh(dto.refreshToken);
    return { ...pair, user: UserResponseDto.from(user) };
  }

  /** Public on purpose: a client whose access token already expired must still be able to sign out. */
  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post("logout")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  logout(@Body() dto: RefreshTokenDto): Promise<void> {
    return this.authService.logout(dto.refreshToken);
  }

  @Get("me")
  @ApiBearerAuth("accessToken")
  @ApiOkResponse({ type: UserResponseDto })
  async me(@CurrentUser() user: AuthenticatedUser): Promise<UserResponseDto> {
    return UserResponseDto.from(await this.authService.me(user.id));
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post("verify-email")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  verifyEmail(@Body() dto: TokenDto): Promise<void> {
    return this.authService.verifyEmail(dto.token);
  }

  @Throttle(AUTH_THROTTLE)
  @Post("resend-verification")
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiBearerAuth("accessToken")
  resendVerification(@CurrentUser() user: AuthenticatedUser): Promise<void> {
    return this.authService.resendVerificationEmail(user.id);
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post("forgot-password")
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiResponse({
    status: 202,
    description: "Always returned, whether or not the address has an account.",
  })
  forgotPassword(@Body() dto: ForgotPasswordDto): Promise<void> {
    return this.authService.forgotPassword(dto.email);
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post("reset-password")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  resetPassword(@Body() dto: ResetPasswordDto): Promise<void> {
    return this.authService.resetPassword(dto.token, dto.password);
  }
}
