import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";

import {
  ROLES_METADATA,
  type UserRoleName,
} from "~/common/decorators/roles.decorator.js";
import type { NestRequest } from "~/common/types.js";

import { authErrors } from "./auth-errors.js";

/**
 * Global guard enforcing @Roles(). Must run after JwtAuthGuard (it is
 * registered after it in AuthModule) because it reads `request.user`.
 * Routes without @Roles() only require authentication.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== "http") {
      return true;
    }
    const required = this.reflector.getAllAndOverride<
      UserRoleName[] | undefined
    >(ROLES_METADATA, [context.getHandler(), context.getClass()]);
    if (!required || required.length === 0) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest<NestRequest>();
    if (!(user && required.includes(user.role))) {
      throw new ForbiddenException(authErrors.forbidden());
    }
    return true;
  }
}
