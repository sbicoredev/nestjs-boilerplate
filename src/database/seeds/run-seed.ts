import dataSource from "~/core/database/data-source.js";

import { seedAdmin } from "./seed-admin.js";

/**
 * Seed entry point: `pnpm run seed` (tsx, from sources) or
 * `pnpm run seed:prod` (node, from dist). Reads, from the environment / .env:
 *
 *   SEED_ADMIN_EMAIL     (default admin@example.com)
 *   SEED_ADMIN_PASSWORD  (required)
 *   SEED_ADMIN_NAME      (default "Administrator")
 *
 * Safe to run repeatedly. Never logs the password.
 */
async function main(): Promise<void> {
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password) {
    throw new Error(
      "SEED_ADMIN_PASSWORD is required (set it in .env or the environment)."
    );
  }

  await dataSource.initialize();
  try {
    const email = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
    const result = await seedAdmin(dataSource, {
      email,
      password,
      name: process.env.SEED_ADMIN_NAME ?? "Administrator",
    });
    console.log(`Admin seed: ${result} (${email})`);
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error) => {
  console.error(
    "Seeding failed:",
    error instanceof Error ? error.message : error
  );
  process.exit(1);
});
