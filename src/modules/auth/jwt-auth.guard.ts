import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";

import { IS_PUBLIC_METADATA } from "~/common/decorators/public.decorator.js";
import type { NestRequest } from "~/common/types.js";

import { authErrors } from "./auth-errors.js";
import { TokenService } from "./token.service.js";

const BEARER_PREFIX = "Bearer ";

/**
 * Global guard: every HTTP route needs a valid access token unless it is
 * decorated with @Public(). On success `request.user` is populated.
 * Non-HTTP contexts (WebSocket, RPC) are denied.
 *
 * The identity comes straight from the signed token claims (no database
 * lookup per request), so a deleted user or a changed role takes effect when
 * the access token expires (JWT_ACCESS_TTL, 15 minutes by default).
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokenService: TokenService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Only HTTP authentication exists. A gateway or RPC handler added later
    // must not become an unauthenticated entry point by default: it is denied
    // until it gets a guard for its own transport.
    if (context.getType() !== "http") {
      return false;
    }
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(
      IS_PUBLIC_METADATA,
      [context.getHandler(), context.getClass()]
    );
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<NestRequest>();
    const header = request.headers.authorization;
    if (!header?.startsWith(BEARER_PREFIX)) {
      throw new UnauthorizedException(authErrors.missingToken());
    }

    request.user = await this.tokenService.verifyAccessToken(
      header.slice(BEARER_PREFIX.length).trim()
    );
    return true;
  }
}
