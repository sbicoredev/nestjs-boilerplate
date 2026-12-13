# Authentication

Code: `src/modules/auth/` (tokens, guards, controller) and `src/modules/users/`.
Decision record: [ADR-0006](./adr/0006-stateless-access-tokens-and-database-refresh-tokens.md).

## Model in one paragraph

A login returns two JWTs. The **access token** is short-lived (`JWT_ACCESS_TTL`,
default 15 minutes), signed with `JWT_ACCESS_SECRET` and verified by signature only,
with no database lookup per request. The **refresh token** is signed with a
_different_ secret (`JWT_REFRESH_SECRET`), lives `JWT_REFRESH_TTL` (default 30 days),
and is also recorded in the `refresh_tokens` table (as a SHA-256 hash). Every refresh
**rotates** it: the presented token is retired and a new pair is issued. Presenting a
token that was already retired is treated as theft and revokes the whole session
("family").

## Every route is private by default

`JwtAuthGuard` and `RolesGuard` are registered as global guards (`APP_GUARD`, in that
order) by `AuthModule`. The rate-limit guard is registered earlier (`CoreModule`), so
the order for every request is **throttler, JWT, roles**. A route is open only if it
carries `@Public()`:

```ts
@Public()
@Get("status")
status() { /* no token needed */ }

@Roles("admin")            // 403 auth.forbidden unless the token's role matches
@Get("reports")
reports() { /* ... */ }

@Get("me")                 // default: needs a valid access token
me(@CurrentUser() user: AuthenticatedUser) { /* user.id, user.email, user.role */ }
```

The health controller is `@Public()` and `@SkipThrottle()`, so probes work without a
token even when Redis is down.

## Endpoints (`/api/auth`)

All credential endpoints are throttled at **10 requests per minute per client IP and
route** (`AUTH_THROTTLE` in `auth.controller.ts`) on top of the global limit.

| Method and path                  | Auth | Success | Notes                                                                                                                           |
| -------------------------------- | ---- | ------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/register`            | no   | 201     | Body `email`, `password` (10-128 chars), `name`. **409 `auth.email_taken`** if the address exists. Queues a verification email. |
| `POST /auth/login`               | no   | 200     | Returns `accessToken`, `refreshToken`, `tokenType`, `expiresIn`, `user`. Same 401 for a wrong password and an unknown account.  |
| `POST /auth/refresh`             | no   | 200     | Body `refreshToken`. Rotates; returns a new pair and the user.                                                                  |
| `POST /auth/logout`              | no   | 204     | Body `refreshToken`. Revokes the session. Idempotent, never reveals whether the token was valid.                                |
| `GET /auth/me`                   | yes  | 200     | The signed-in user.                                                                                                             |
| `POST /auth/verify-email`        | no   | 204     | Body `token` from the emailed link. One use only.                                                                               |
| `POST /auth/resend-verification` | yes  | 202     | Quiet no-op if already verified. Invalidates the previous link.                                                                 |
| `POST /auth/forgot-password`     | no   | 202     | Always 202, whether or not the address has an account.                                                                          |
| `POST /auth/reset-password`      | no   | 204     | Body `token`, `password`. Revokes every session of the user.                                                                    |

Admin only (`@Roles("admin")`): `GET /users`, `GET /users/:id`, `DELETE /users/:id`
(soft delete; an admin cannot delete themselves).

Error codes in the Problem Details `code` member: `auth.invalid_credentials`,
`auth.missing_token`, `auth.invalid_token`, `auth.invalid_refresh_token`,
`auth.refresh_token_reused`, `auth.invalid_action_token`, `auth.email_taken`,
`auth.forbidden`.

## Passwords

scrypt from `node:crypto` (no native dependency), N=2^15, r=8, p=1, stored as
`scrypt$N$r$p$salt$hash`. The parameters travel with the hash, so they can be raised
later: a successful login re-hashes when `needsRehash()` says the stored cost is
outdated. A login for an unknown email still spends one scrypt computation
(`verifyAgainstDummy`) so response time does not reveal which accounts exist.
`passwordHash` is `select: false` on the entity and never appears in a response.

## Refresh-token rotation, step by step

1. `POST /auth/refresh` verifies the JWT signature, looks the token up by its SHA-256.
2. Unknown, expired or mismatched token: 401 `auth.invalid_refresh_token`.
3. Token already revoked: **reuse detected**. The whole family is revoked and the call
   fails with 401 `auth.refresh_token_reused`.
4. A soft-deleted user cannot refresh (family revoked, 401).
5. Otherwise one transaction marks the old token revoked with a conditional
   `UPDATE ... WHERE revokedAt IS NULL` and inserts the new one. Of two concurrent
   refreshes with the same token exactly one wins; the loser is treated as a replay.

Logout revokes the family. A password reset revokes every family of that user.

## Email verification and password reset

Both use opaque one-time tokens (`OneTimeTokenService`): random value in the link, only
its SHA-256 in the `one_time_tokens` table. Issuing a new token invalidates the older
unused one of the same type; consuming is a single conditional `UPDATE`, so a token
cannot be spent twice even under concurrency. Links point at `FRONTEND_URL`
(`/verify-email?token=...`, `/reset-password?token=...`); TTLs are
`AUTH_EMAIL_VERIFICATION_TTL` (24 h) and `AUTH_PASSWORD_RESET_TTL` (1 h). The emails are
sent through the [queue](./queues.md). Verification is recorded
(`users.emailVerifiedAt`) but **not enforced**: an unverified user can log in. Add a
check in `AuthService.login` if your product needs it.

## Roles

`users.role` is `user` or `admin` (`USER_ROLE_MAP`). The role is copied into the access
token. Create the first admin with `make seed` (`SEED_ADMIN_EMAIL`,
`SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME`); the seed is idempotent and creates a
verified admin.

## Known trade-offs

- **Access tokens cannot be revoked.** A deleted user, a changed role or a logout keeps
  working on already-issued access tokens until they expire, up to `JWT_ACCESS_TTL`
  (15 minutes by default). Refresh stops immediately. Keep the TTL short; if you need
  instant revocation, add a lookup (or a deny-list) to `JwtAuthGuard`.
- **Registration reveals existing addresses.** `register` answers 409 for a duplicate
  email, which lets a caller test whether an address has an account. That is a usability
  choice (the user learns why registration failed); the throttle (10/min/IP) limits
  enumeration. If you cannot accept it, answer 202 for every registration and email the
  owner of an existing account instead. `login` and `forgot-password` do not leak.
- **The refresh table grows.** Rotated, revoked and expired rows (and used or expired
  rows in `one_time_tokens`) are never deleted. Run a periodic purge, for example daily:
  `DELETE FROM refresh_tokens WHERE "expiresAt" < now() - interval '7 days';` and the
  same for `one_time_tokens`. There is no built-in scheduler.
- **Queued payloads hold live links.** The email job in Redis contains the one-time-token
  URL in plain text until the job is removed, so anyone who can read the queue's Redis
  can reset passwords for pending jobs. Keep Redis private and authenticated
  ([Queues](./queues.md#security)).
- **If the queue is down,** the email is not sent (the request still succeeds and a
  warning is logged); the user can use "resend verification" or "forgot password" again.
- Tokens travel in the JSON body and the `Authorization` header, not in cookies, so the
  API is not exposed to CSRF; store them carefully on the client.
