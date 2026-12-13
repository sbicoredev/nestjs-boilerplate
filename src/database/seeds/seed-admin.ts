import type { DataSource } from "typeorm";

import { normalizeEmail } from "~/common/utils/normalize-email.js";
import { hashPassword } from "~/modules/auth/password.js";
import { User } from "~/modules/users/entities/user.entity.js";

export interface SeedAdminInput {
  email: string;
  password: string;
  name: string;
}

export type SeedAdminResult = "created" | "promoted" | "unchanged";

const MIN_PASSWORD_LENGTH = 10;

/**
 * Idempotently ensures an admin user exists. Plain functions over a
 * DataSource — no Nest DI, because the seed runs under tsx, which does not
 * emit the decorator metadata Nest needs.
 *
 * - no such user      -> created as a verified admin
 * - user exists       -> promoted to admin if they are not one (password untouched)
 * - already an admin  -> left alone
 */
export async function seedAdmin(
  dataSource: DataSource,
  input: SeedAdminInput
): Promise<SeedAdminResult> {
  if (input.password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `SEED_ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters.`
    );
  }
  const users = dataSource.getRepository(User);
  const email = normalizeEmail(input.email);

  const existing = await users.findOneBy({ email });
  if (existing) {
    if (existing.role === "admin") {
      return "unchanged";
    }
    await users.update({ id: existing.id }, { role: "admin" });
    return "promoted";
  }

  await users.save(
    users.create({
      email,
      name: input.name,
      passwordHash: await hashPassword(input.password),
      role: "admin",
      emailVerifiedAt: new Date(),
    })
  );
  return "created";
}
