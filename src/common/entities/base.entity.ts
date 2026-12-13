import {
  BeforeInsert,
  CreateDateColumn,
  DeleteDateColumn,
  PrimaryColumn,
  UpdateDateColumn,
} from "typeorm";

import { uuidv7 } from "../utils/uuidv7.js";

/**
 * Base class for every persisted entity: a time-ordered uuidv7 primary key,
 * automatic created/updated timestamps and soft delete.
 *
 * Every column states its `type` explicitly. The migration CLI and the
 * seed script run under tsx/esbuild, which do not emit decorator metadata,
 * so TypeORM cannot infer column types from the TypeScript types there.
 *
 * Soft delete: `repository.softRemove()/softDelete()` set `deletedAt`, and
 * TypeORM's find* methods hide such rows automatically.
 */
export abstract class BaseEntity {
  @PrimaryColumn({ type: "uuid" })
  id: string;

  @CreateDateColumn({ type: "timestamptz" })
  createdAt: Date;

  @UpdateDateColumn({ type: "timestamptz" })
  updatedAt: Date;

  @DeleteDateColumn({ type: "timestamptz", nullable: true })
  deletedAt: Date | null;

  @BeforeInsert()
  protected assignId(): void {
    this.id ??= uuidv7();
  }
}
