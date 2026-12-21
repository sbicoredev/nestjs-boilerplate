import { registerAs } from "@nestjs/config";
import { Expose } from "class-transformer";
import {
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateIf,
} from "class-validator";

import {
  EMAIL_CONFIG_TOKEN,
  STRICT_ENVIRONMENTS,
} from "~/common/constants/config.js";
import { EMAIL_PROVIDER_MAP } from "~/common/constants/mappings.js";
import { validatedConfig } from "~/common/utils/validate-config.js";

export class EmailConfig {
  @Expose({ name: "EMAIL_PROVIDER" })
  @IsString()
  @IsIn(Object.values(EMAIL_PROVIDER_MAP))
  @IsNotEmpty()
  provider: keyof typeof EMAIL_PROVIDER_MAP = "smtp";

  @Expose({ name: "EMAIL_FROM_ADDRESS" })
  @IsString()
  @IsNotEmpty()
  fromAddress: string;

  @Expose({ name: "EMAIL_FROM_NAME" })
  @IsString()
  @IsNotEmpty()
  fromName: string;

  /**
   * The development default points at the Mailpit container. It is refused in
   * production and staging (see `emailConfig` below), where it could only
   * ever fail at send time.
   */
  @Expose({ name: "SMTP_URL" })
  @IsString()
  @IsOptional()
  smtpUrl = "smtp://localhost:1025";

  /** Seconds to wait for the TCP connection and the server greeting. */
  @Expose({ name: "SMTP_CONNECT_TIMEOUT" })
  @Max(100)
  @Min(1)
  @IsNumber()
  @IsOptional()
  connectTimeout: number = 10;

  /** Seconds a connected SMTP socket may sit idle before the send fails. */
  @Expose({ name: "SMTP_SOCKET_TIMEOUT" })
  @Max(600)
  @Min(1)
  @IsNumber()
  @IsOptional()
  socketTimeout: number = 30;

  @Expose({ name: "SENDGRID_API_KEY" })
  @ValidateIf((config: EmailConfig) => config.provider === "sendgrid")
  @IsString()
  @IsNotEmpty()
  sendgridApiKey?: string;
}

export const emailConfig = registerAs<EmailConfig>(EMAIL_CONFIG_TOKEN, () => {
  const config = validatedConfig(process.env, EmailConfig);
  if (
    config.provider === "smtp" &&
    STRICT_ENVIRONMENTS.has(process.env.NODE_ENV ?? "") &&
    !process.env.SMTP_URL?.trim()
  ) {
    throw new Error(
      "Configuration validation failed:\nSMTP_URL is required when EMAIL_PROVIDER=smtp in production and staging."
    );
  }
  return config;
});
