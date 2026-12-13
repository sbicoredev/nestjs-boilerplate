import "reflect-metadata";

import { Column, Entity, Index } from "typeorm";

import { USER_ROLE_MAP } from "~/common/constants/mappings.js";
import { BaseEntity } from "~/common/entities/base.entity.js";

@Entity("users")
// Unique among *live* rows only, so a soft-deleted account frees its address.
@Index("UQ_users_email_active", ["email"], {
  unique: true,
  where: '"deletedAt" IS NULL',
})
export class User extends BaseEntity {
  /** Always stored normalised (see normalizeEmail). */
  @Column({ type: "varchar", length: 320 })
  email: string;

  /** scrypt hash. `select: false`: only loaded when explicitly asked for. */
  @Column({ type: "varchar", length: 512, select: false })
  passwordHash: string;

  @Column({ type: "varchar", length: 100 })
  name: string;

  @Column({
    type: "enum",
    enum: Object.values(USER_ROLE_MAP),
    enumName: "user_role",
    default: USER_ROLE_MAP.user,
  })
  role: keyof typeof USER_ROLE_MAP;

  /** Null until the address is confirmed via the emailed link. */
  @Column({ type: "timestamptz", nullable: true })
  emailVerifiedAt: Date | null;
}
