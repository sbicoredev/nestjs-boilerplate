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

export const ONE_TIME_TOKEN_TYPES = [
  "email_verification",
  "password_reset",
] as const;
export type OneTimeTokenType = (typeof ONE_TIME_TOKEN_TYPES)[number];

/**
 * Single-use tokens emailed to users (verify email, reset password). The
 * raw token is 32 random bytes that only ever exist in the email; the
 * database holds its sha256.
 */
@Entity("one_time_tokens")
@Index("IDX_one_time_tokens_user_type", ["userId", "type"])
export class OneTimeToken {
  @PrimaryColumn({ type: "uuid" })
  id: string;

  @Column({ type: "uuid" })
  userId: string;

  @ManyToOne(() => User, { onDelete: "CASCADE", nullable: false })
  @JoinColumn({ name: "userId" })
  user?: User;

  @Column({
    type: "enum",
    enum: ONE_TIME_TOKEN_TYPES,
    enumName: "one_time_token_type",
  })
  type: OneTimeTokenType;

  @Column({ type: "varchar", length: 64, unique: true })
  tokenHash: string;

  @Column({ type: "timestamptz" })
  expiresAt: Date;

  @Column({ type: "timestamptz", nullable: true })
  usedAt: Date | null;

  @CreateDateColumn({ type: "timestamptz" })
  createdAt: Date;
}
