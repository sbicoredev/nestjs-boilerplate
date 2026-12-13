import { SetMetadata } from "@nestjs/common";

import type { USER_ROLE_MAP } from "../constants/mappings.js";

export const ROLES_METADATA = "roles";

export type UserRoleName = keyof typeof USER_ROLE_MAP;

/**
 * Restricts a route (or controller) to users holding one of the given
 * roles. Enforced by the global RolesGuard; routes without @Roles() only
 * require authentication.
 */
export const Roles = (...roles: UserRoleName[]) =>
  SetMetadata(ROLES_METADATA, roles);
