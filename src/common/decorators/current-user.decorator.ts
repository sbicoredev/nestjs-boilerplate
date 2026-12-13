import { createParamDecorator, type ExecutionContext } from "@nestjs/common";

import type { AuthenticatedUser, NestRequest } from "../types.js";

/** Injects the authenticated user attached to the request by JwtAuthGuard. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser => {
    const request = context.switchToHttp().getRequest<NestRequest>();
    return request.user as AuthenticatedUser;
  }
);
