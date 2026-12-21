import { registerAs } from "@nestjs/config";
import { Expose, Transform, type TransformFnParams } from "class-transformer";
import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  Min,
  MinLength,
} from "class-validator";

import {
  AUTH_CONFIG_TOKEN,
  STRICT_ENVIRONMENTS,
} from "~/common/constants/config.js";
import { validatedConfig } from "~/common/utils/validate-config.js";

const MIN_SECRET_LENGTH = 32;
const PLACEHOLDER_MARKER = "change-me";
const SECRET_ENV_KEYS = ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"] as const;
// Real-looking secrets that earlier revisions of .env.example shipped. They
// are public, so anyone who copied that file holds forgeable secrets.
const PUBLISHED_SECRETS = new Set([
  "pCkrH7t2ozJ3R0YlJH6eCnFyiqmgEHm9G1tiwKMWVLcToLJbx1ibD4I/ckLCjrt6",
  "H9hNOOwqAIUy5tDsXafEBV5e12IFHejzbmyURCV88ph452UCJ1aSLnZnjoSLAO5G",
]);
// Environments where a copy-pasted placeholder secret would be a real hole.
const TRAILING_SLASHES = /\/+$/u;
const ONE_DAY = 86_400;

export class AuthConfig {
  /** HMAC secret for access tokens. Must differ from the refresh secret. */
  @Expose({ name: "JWT_ACCESS_SECRET" })
  @IsString()
  @MinLength(MIN_SECRET_LENGTH)
  accessSecret: string;

  /** HMAC secret for refresh tokens. Must differ from the access secret. */
  @Expose({ name: "JWT_REFRESH_SECRET" })
  @IsString()
  @MinLength(MIN_SECRET_LENGTH)
  refreshSecret: string;

  /** In seconds. Keep short: access tokens are stateless and not revocable. */
  @Expose({ name: "JWT_ACCESS_TTL" })
  @Min(60)
  @Max(ONE_DAY)
  @IsNumber()
  @IsOptional()
  accessTtl: number = 900;

  /** In seconds (default 30 days). */
  @Expose({ name: "JWT_REFRESH_TTL" })
  @Min(3600)
  @Max(ONE_DAY * 365)
  @IsNumber()
  @IsOptional()
  refreshTtl: number = ONE_DAY * 30;

  @Expose({ name: "JWT_ISSUER" })
  @IsString()
  @IsNotEmpty()
  @IsOptional()
  issuer: string = "nestjs-boilerplate";

  /** In seconds. */
  @Expose({ name: "AUTH_EMAIL_VERIFICATION_TTL" })
  @Min(60)
  @IsNumber()
  @IsOptional()
  emailVerificationTtl: number = ONE_DAY;

  /** In seconds. */
  @Expose({ name: "AUTH_PASSWORD_RESET_TTL" })
  @Min(60)
  @IsNumber()
  @IsOptional()
  passwordResetTtl: number = 3600;

  /** Base URL of the frontend; used to build links in auth emails. */
  @Expose({ name: "FRONTEND_URL" })
  @Transform(({ value }: TransformFnParams) =>
    typeof value === "string" ? value.replace(TRAILING_SLASHES, "") : value
  )
  @IsUrl({ require_tld: false, require_protocol: true })
  @IsOptional()
  frontendUrl: string = "http://localhost:3000";
}

export const authConfig = registerAs<AuthConfig>(AUTH_CONFIG_TOKEN, () => {
  const config = validatedConfig(process.env, AuthConfig);

  if (config.accessSecret === config.refreshSecret) {
    throw new Error(
      "Configuration validation failed:\nJWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different values."
    );
  }

  if (STRICT_ENVIRONMENTS.has(process.env.NODE_ENV ?? "")) {
    const placeholders = SECRET_ENV_KEYS.filter((key) =>
      (process.env[key] ?? "").toLowerCase().includes(PLACEHOLDER_MARKER)
    );
    const published = SECRET_ENV_KEYS.filter((key) =>
      PUBLISHED_SECRETS.has(process.env[key] ?? "")
    );
    if (published.length > 0) {
      throw new Error(
        `Configuration validation failed:\n${published.join(", ")} ${published.length > 1 ? "are secrets" : "is a secret"} that was published in an earlier .env.example. Generate real secrets (e.g. \`openssl rand -base64 48\`).`
      );
    }
    if (placeholders.length > 0) {
      throw new Error(
        `Configuration validation failed:\n${placeholders.join(", ")} still contain the "${PLACEHOLDER_MARKER}" placeholder. Generate real secrets (e.g. \`openssl rand -base64 48\`) before running with NODE_ENV=${process.env.NODE_ENV}.`
      );
    }
  }

  return config;
});
