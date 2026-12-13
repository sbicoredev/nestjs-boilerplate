import "reflect-metadata";

import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from "typeorm";

import { User } from "~/modules/users/entities/user.entity.js";

/**
 * One row per refresh token ever issued. Only the sha256 of the token is
 * stored, so a database leak does not yield usable tokens.
 *
 * Tokens form *families*: a login starts a family, every rotation adds a
 * member. Presenting an already-rotated (revoked) token means it was
 * stolen or replayed, so the whole family is revoked.
 */
@Entity("refresh_tokens")
@Index("IDX_refresh_tokens_user", ["userId"])
@Index("IDX_refresh_tokens_family", ["familyId"])
export class RefreshToken {
  /** Also the `jti` claim of the token. */
  @PrimaryColumn({ type: "uuid" })
  id: string;

  @Column({ type: "uuid" })
  userId: string;

  @ManyToOne(() => User, { onDelete: "CASCADE", nullable: false })
  @JoinColumn({ name: "userId" })
  user?: User;

  @Column({ type: "uuid" })
  familyId: string;

  @Column({ type: "varchar", length: 64, unique: true })
  tokenHash: string;

  @Column({ type: "timestamptz" })
  expiresAt: Date;

  @Column({ type: "timestamptz", nullable: true })
  revokedAt: Date | null;

  /** The token that replaced this one on rotation. */
  @Column({ type: "uuid", nullable: true })
  replacedById: string | null;

  @CreateDateColumn({ type: "timestamptz" })
  createdAt: Date;
}
