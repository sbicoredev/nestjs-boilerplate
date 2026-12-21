import type { NextFunction, Request, Response } from "express";

import type { UserRoleName } from "./decorators/roles.decorator.js";

/** The identity JwtAuthGuard attaches to `request.user` (from the access-token claims). */
export type AuthenticatedUser = {
  id: string;
  email: string;
  role: UserRoleName;
};

export type NestRequest = Request & { id: string; user?: AuthenticatedUser };
export type NestResponse = Response;
export type NestNextFunction = NextFunction;
