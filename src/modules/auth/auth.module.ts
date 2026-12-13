import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { JwtModule } from "@nestjs/jwt";
import { TypeOrmModule } from "@nestjs/typeorm";

import { EmailModule } from "~/core/email/email.module.js";

import { UsersModule } from "../users/users.module.js";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { OneTimeToken } from "./entities/one-time-token.entity.js";
import { RefreshToken } from "./entities/refresh-token.entity.js";
import { JwtAuthGuard } from "./jwt-auth.guard.js";
import { OneTimeTokenService } from "./one-time-token.service.js";
import { RolesGuard } from "./roles.guard.js";
import { TokenService } from "./token.service.js";

@Module({
  imports: [
    // No secret here on purpose: access and refresh tokens use different
    // secrets, passed per call by TokenService (from AuthConfig).
    JwtModule.register({}),
    TypeOrmModule.forFeature([RefreshToken, OneTimeToken]),
    // EmailQueue (verification / password-reset mails). EmailModule is not
    // global, so it has to be imported where it is used.
    EmailModule,
    UsersModule,
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    TokenService,
    OneTimeTokenService,
    // Order matters: authenticate first, then authorise by role.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [TokenService],
})
export class AuthModule {}
