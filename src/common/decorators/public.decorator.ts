import { SetMetadata } from "@nestjs/common";

export const IS_PUBLIC_METADATA = "is_public";

/**
 * Opts a route (or a whole controller) out of the global JwtAuthGuard.
 * Every route requires a valid access token unless it is marked @Public().
 */
export const Public = () => SetMetadata(IS_PUBLIC_METADATA, true);
