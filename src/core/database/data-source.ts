import { DataSource } from "typeorm";

import { loadEnv } from "~/common/utils/load-env.js";
import { readBooleanEnv } from "~/common/utils/parse-boolean.js";

/**
 * Standalone DataSource used ONLY by the TypeORM migration CLI
 * (`pnpm run migration:*`) and the seed script, not by the running
 * application.
 *
 * This is a deliberate, narrow exception to "never read process.env
 * outside src/configs/*.config.ts": these entry points run outside Nest's
 * DI container, so there is no ConfigService / validatedConfig() available.
 * It reads the same env vars as src/configs/database.config.ts (DB_URL,
 * DB_ENABLE_SSL, DB_SSL_REJECT_UNAUTHORIZED) and the same env file
 * as core/core.module.ts (`.env.test.local` under NODE_ENV=test, else
 * `.env`; `${VAR}` references are expanded), but does its own lightweight,
 * unvalidated parsing.
 *
 * Entities and migrations are located relative to *this file*, so the same
 * definition works from TypeScript sources (`src/`, via tsx) and from the
 * compiled output (`dist/`, via plain node):
 *
 *   src/core/database/data-source.ts   -> src/**\/*.entity.ts, src/database/migrations/*.ts
 *   dist/core/database/data-source.js  -> dist/**\/*.entity.js, dist/database/migrations/*.js
 *
 * `synchronize` is always false here — this DataSource exists precisely
 * so schema changes go through reviewable migrations instead.
 */

loadEnv();

const isTest = process.env.NODE_ENV === "test";
const root = `${import.meta.dirname}/../..`; // src/ or dist/

const enableSSL = readBooleanEnv(process.env, "DB_ENABLE_SSL", true);
const sslRejectUnauthorized = readBooleanEnv(
  process.env,
  "DB_SSL_REJECT_UNAUTHORIZED",
  true
);

export default new DataSource({
  type: "postgres",
  url: process.env.DB_URL,
  ssl: enableSSL ? { rejectUnauthorized: sslRejectUnauthorized } : false,
  entities: [`${root}/**/*.entity.{ts,js}`],
  migrations: [`${root}/database/migrations/*.{ts,js}`],
  migrationsTableName: "migrations",
  synchronize: false,
  // Never "query": parameters would put password hashes in the console.
  logging: isTest ? false : ["error", "warn", "migration"],
});
