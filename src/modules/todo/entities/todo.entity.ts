import "reflect-metadata";

import { Column, Entity, Index, JoinColumn, ManyToOne } from "typeorm";

import { BaseEntity } from "~/common/entities/base.entity.js";
import { User } from "~/modules/users/entities/user.entity.js";

@Entity("todos")
@Index("IDX_todos_owner_created", ["ownerId", "createdAt"])
export class Todo extends BaseEntity {
  @Column({ type: "varchar", length: 500 })
  title: string;

  @Column({ type: "boolean", default: false })
  isCompleted: boolean;

  @Column({ type: "uuid" })
  ownerId: string;

  @ManyToOne(() => User, { onDelete: "CASCADE", nullable: false })
  @JoinColumn({ name: "ownerId" })
  owner?: User;
}
