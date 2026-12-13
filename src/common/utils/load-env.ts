import dotenv from "dotenv";
import { expand } from "dotenv-expand";

/**
 * The env file the app reads: `.env.test.local` under NODE_ENV=test,
 * otherwise `.env`. Shared by ConfigModule, the OpenTelemetry bootstrap,
 * the migration DataSource and the seed script so they can never disagree.
 */
export function resolveEnvFilePath(): string {
  return process.env.NODE_ENV === "test" ? ".env.test.local" : ".env";
}

let loaded = false;

/**
 * Loads the env file into `process.env` (without overriding variables that
 * are already set, so real environment variables always win) and expands
 * `${VAR}` references, since `.env.example` relies on them.
 *
 * Idempotent. A missing file is fine: containers get their configuration
 * from real environment variables.
 */
export function loadEnv(): void {
  if (loaded) {
    return;
  }
  loaded = true;
  const result = dotenv.config({ path: resolveEnvFilePath(), quiet: true });
  if (!result.error) {
    expand(result);
  }
}
