# Database schema

PostgreSQL, managed with TypeORM. The entities are the source of truth (`src/modules/*/entities/` and `src/common/entities/base.entity.ts`), and the SQL history is in `src/database/migrations/`.

Column names are camelCase in SQL. Timestamps are `timestamp with time zone`. Primary keys are UUIDv7 values assigned by the app.

## Relationships

```mermaid
erDiagram
    users ||--o{ refresh_tokens : "has sessions"
    users ||--o{ one_time_tokens : "has"
    users ||--o{ todos : "owns"

    users {
        uuid id PK
        varchar email "unique among live rows"
        varchar passwordHash "select false"
        varchar name
        user_role role "user or admin"
        timestamptz emailVerifiedAt
        timestamptz createdAt
        timestamptz updatedAt
        timestamptz deletedAt "soft delete"
    }
    refresh_tokens {
        uuid id PK
        uuid userId FK
        uuid familyId "one per session"
        varchar tokenHash "SHA-256, unique"
        timestamptz expiresAt
        timestamptz revokedAt
        uuid replacedById
        timestamptz createdAt
    }
    one_time_tokens {
        uuid id PK
        uuid userId FK
        one_time_token_type type
        varchar tokenHash "SHA-256, unique"
        timestamptz expiresAt
        timestamptz usedAt
        timestamptz createdAt
    }
    todos {
        uuid id PK
        uuid ownerId FK
        varchar title
        boolean isCompleted
        timestamptz createdAt
        timestamptz updatedAt
        timestamptz deletedAt "soft delete"
    }
```

All foreign keys point at `users.id` with `ON DELETE CASCADE`. In normal use rows are soft-deleted, so the cascade only matters if you hard-delete a user.

## Tables

### `users`

| Column            | Type             | Notes                                                         |
| ----------------- | ---------------- | ------------------------------------------------------------- |
| `id`              | uuid, PK         | UUIDv7                                                        |
| `email`           | varchar(320)     | Stored normalised. Unique only where `deletedAt IS NULL`      |
| `passwordHash`    | varchar(512)     | scrypt hash. `select: false`, so it is only loaded on request |
| `name`            | varchar(100)     |                                                               |
| `role`            | enum `user_role` | `user` (default) or `admin`                                   |
| `emailVerifiedAt` | timestamptz      | Null until the address is confirmed                           |
| `createdAt`       | timestamptz      | Default now                                                   |
| `updatedAt`       | timestamptz      | Default now, updated automatically                            |
| `deletedAt`       | timestamptz      | Null for live rows                                            |

Index: `UQ_users_email_active`, a unique partial index on `email` where `deletedAt IS NULL`.

### `refresh_tokens`

| Column         | Type        | Notes                                                           |
| -------------- | ----------- | --------------------------------------------------------------- |
| `id`           | uuid, PK    | Matches the `jti` claim of the token                            |
| `userId`       | uuid        | FK to `users`                                                   |
| `familyId`     | uuid        | Shared by every token of one session. Revoked together on reuse |
| `tokenHash`    | varchar(64) | SHA-256 of the token. Unique                                    |
| `expiresAt`    | timestamptz |                                                                 |
| `revokedAt`    | timestamptz | Set when the token is rotated or revoked                        |
| `replacedById` | uuid        | The token that replaced this one on rotation                    |
| `createdAt`    | timestamptz | Default now                                                     |

Indexes: `IDX_refresh_tokens_family` on `familyId`, `IDX_refresh_tokens_user` on `userId`.

### `one_time_tokens`

| Column      | Type                       | Notes                                    |
| ----------- | -------------------------- | ---------------------------------------- |
| `id`        | uuid, PK                   |                                          |
| `userId`    | uuid                       | FK to `users`                            |
| `type`      | enum `one_time_token_type` | `email_verification` or `password_reset` |
| `tokenHash` | varchar(64)                | SHA-256 of the token. Unique             |
| `expiresAt` | timestamptz                |                                          |
| `usedAt`    | timestamptz                | Set when the token is spent              |
| `createdAt` | timestamptz                | Default now                              |

Index: `IDX_one_time_tokens_user_type` on `userId, type`.

### `todos`

| Column        | Type         | Notes                              |
| ------------- | ------------ | ---------------------------------- |
| `id`          | uuid, PK     | UUIDv7                             |
| `title`       | varchar(500) |                                    |
| `isCompleted` | boolean      | Default `false`                    |
| `ownerId`     | uuid         | FK to `users`                      |
| `createdAt`   | timestamptz  | Default now                        |
| `updatedAt`   | timestamptz  | Default now, updated automatically |
| `deletedAt`   | timestamptz  | Null for live rows                 |

Index: `IDX_todos_owner_created` on `ownerId, createdAt`.

## Housekeeping

`refresh_tokens` and `one_time_tokens` are never purged by the app. See [Authentication](../architecture/authentication.md#trade-offs) for a purge query.

## Migrations

| File                              | Does                                        |
| --------------------------------- | ------------------------------------------- |
| `1797067338437-initial-schema.ts` | Creates all tables, enums and indexes above |

See [Database and migrations](../guides/database-and-migrations.md).
