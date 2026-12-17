export const ENV_MAP = {
  development: "development",
  staging: "staging",
  production: "production",
  test: "test",
} as const;

export const LOG_LEVEL_MAP = {
  trace: "trace",
  debug: "debug",
  info: "info",
  warn: "warn",
  error: "error",
  fatal: "fatal",
} as const;

export const LOG_SERVICE_MAP = {
  /** Pretty, colourised text. Development only. */
  console: "console",
  /** One JSON object per line on stdout. The production default. */
  json: "json",
  /** JSON on stdout AND shipped over OTLP. */
  opentelemetry: "opentelemetry",
} as const;

export const EMAIL_TEMPLATE_MAP = {
  "verify-email": "verify-email",
  "reset-password": "reset-password",
} as const;

export const EMAIL_PROVIDER_MAP = {
  smtp: "smtp",
  sendgrid: "sendgrid",
} as const;

export const USER_ROLE_MAP = {
  user: "user",
  admin: "admin",
} as const;
