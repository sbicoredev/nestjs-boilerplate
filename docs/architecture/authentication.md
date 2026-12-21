# Authentication

Code lives in `src/modules/auth/` (tokens, guards, controller) and `src/modules/users/`. The decision record is [ADR 6](../adr/0006-stateless-access-tokens-and-database-refresh-tokens.md). Request and response shapes are in [Routes and endpoints](../reference/routes.md).

## The model

A login returns two JWTs.

- The **access token** is short-lived (`JWT_ACCESS_TTL`, 15 minutes by default) and signed with `JWT_ACCESS_SECRET`. It is verified by signature alone, with no database lookup per request.
- The **refresh token** is signed with a different secret (`JWT_REFRESH_SECRET`) and lasts `JWT_REFRESH_TTL` (30 days by default). Its SHA-256 hash is stored in the `refresh_tokens` table.

Every refresh **rotates** the token: the one you present is retired and you get a new pair. Presenting a token that was already retired is treated as theft, and the whole session (the token "family") is revoked.

## Every route is private by default

`AuthModule` registers `JwtAuthGuard` and `RolesGuard` as global guards, in that order. The rate-limit guard is registered earlier, in `CoreModule`. For every request the order is therefore **throttler, JWT, roles**. Both guards only handle HTTP. Any other context (WebSocket, RPC) is denied, so a gateway added later is closed until it gets a guard for its own transport.

A route is open only if it carries `@Public()`:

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

The health controller is `@Public()` and `@SkipThrottle()`, so probes work without a token even when Redis is down.

## Endpoints

All of these sit under `/api/auth`. The credential endpoints are limited to 10 requests per minute per client IP and route, on top of the global limit. See the [endpoint table](../reference/routes.md#auth) for status codes and bodies.

| Endpoint                         | What it does                                                                                                                                  |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/register`            | Creates the account and queues a verification email. Answers 409 `auth.email_taken` for a duplicate                                           |
| `POST /auth/login`               | Returns the token pair and the user. A wrong password and an unknown email give the same 401                                                  |
| `POST /auth/refresh`             | Rotates the refresh token and returns a new pair                                                                                              |
| `POST /auth/logout`              | Revokes the session. Idempotent, and never reveals whether the token was valid                                                                |
| `GET /auth/me`                   | The signed-in user                                                                                                                            |
| `POST /auth/verify-email`        | Marks the address verified using the token from the emailed link                                                                              |
| `POST /auth/resend-verification` | Sends a new link. Does nothing if the address is already verified                                                                             |
| `POST /auth/forgot-password`     | Always answers 202, in about the same time, whether or not the address has an account. The token and the email are handled after the response |
| `POST /auth/reset-password`      | Sets a new password and revokes every session of that user                                                                                    |

Admin-only routes (`@Roles("admin")`) are `GET /users`, `GET /users/:id` and `DELETE /users/:id`. Deleting is a soft delete, and an admin can't delete themselves.

Domain errors carry a stable `code` in the Problem Details body: `auth.invalid_credentials`, `auth.missing_token`, `auth.invalid_token`, `auth.invalid_refresh_token`, `auth.refresh_token_reused`, `auth.invalid_action_token`, `auth.email_taken` and `auth.forbidden`.

## Passwords

Passwords are hashed with scrypt from `node:crypto`, so there is no native dependency. The cost is N=2^15, r=8, p=1, and the stored value looks like `scrypt$N$r$p$salt$hash`. The parameters travel with the hash. When the cost is raised later, a successful login re-hashes the password if `needsRehash()` says the stored one is out of date.

A login for an unknown email still performs one scrypt computation (`verifyAgainstDummy`), so response time doesn't reveal which accounts exist. `passwordHash` is `select: false` on the entity and never appears in a response.

## Refresh-token rotation

```mermaid
flowchart TD
    start([POST /auth/refresh]) --> sig{Valid JWT signature<br/>and known hash?}
    sig -- no --> inv[401 auth.invalid_refresh_token]
    sig -- yes --> rev{Already revoked?}
    rev -- yes --> reuse[Revoke the whole family<br/>401 auth.refresh_token_reused]
    rev -- no --> exp{Expired?}
    exp -- yes --> inv
    exp -- no --> usr{User still exists?}
    usr -- no --> gone[Revoke family<br/>401 auth.invalid_refresh_token]
    usr -- yes --> cas["One transaction:<br/>UPDATE ... SET revokedAt WHERE revokedAt IS NULL"]
    cas -- 0 rows --> reuse
    cas -- 1 row --> issue[Insert the new token<br/>same family, return the pair]
```

The conditional `UPDATE` is what makes concurrent use safe. If two requests present the same token at once, exactly one updates a row. The other is treated as a replay.

Logout revokes the family. A password reset revokes every family of that user.

## Email verification and password reset

Both use opaque one-time tokens (`OneTimeTokenService`). The link carries a random value, and only its SHA-256 goes into `one_time_tokens`.

- Issuing a new token invalidates the older unused one of the same type.
- Consuming a token is a single conditional `UPDATE`, so it can't be spent twice, even concurrently.
- Links point at `FRONTEND_URL`: `/verify-email?token=...` and `/reset-password?token=...`.
- Tokens expire after `AUTH_EMAIL_VERIFICATION_TTL` (24 hours) and `AUTH_PASSWORD_RESET_TTL` (1 hour).
- The emails go through the [queue](queues.md).

Verification is recorded in `users.emailVerifiedAt` but is **not enforced**: an unverified user can log in. If your product needs it, add a check in `AuthService.login`.

## Roles

`users.role` is `user` or `admin` (`USER_ROLE_MAP`). The role is copied into the access token. Create the first admin with `make seed`. See [Database and migrations](../guides/database-and-migrations.md#seeding).

## Trade-offs

These are deliberate. Know them before you build on top.

- **Access tokens can't be revoked.** A deleted user, a changed role or a logout stays effective on already-issued access tokens until they expire, up to `JWT_ACCESS_TTL`. Refreshing stops immediately. Keep the TTL short. If you need instant revocation, add a lookup or a deny-list to `JwtAuthGuard`.
- **Registration reveals existing addresses.** `register` answers 409 for a duplicate email, so a caller can test whether an address has an account. The user learns why registration failed, and the 10-per-minute throttle limits enumeration. If you can't accept that, answer 202 for every registration and email the owner of the existing account instead. `login` and `forgot-password` don't leak.
- **The token tables grow.** Rotated, revoked and expired rows in `refresh_tokens`, and used or expired rows in `one_time_tokens`, are never deleted. There is no built-in scheduler, so run a periodic purge, for example daily:

  ```sql
  DELETE FROM refresh_tokens   WHERE "expiresAt" < now() - interval '7 days';
  DELETE FROM one_time_tokens  WHERE "expiresAt" < now() - interval '7 days';
  ```

- **Queued email jobs hold live links.** The job in Redis contains the one-time-token URL in plain text until the job is removed. Anyone who can read that Redis can reset passwords for pending jobs. Keep Redis private and authenticated. See [Queues](queues.md#security).
- **If the queue is down, the email is not sent.** The request still succeeds and a warning is logged. The user can ask again with "resend verification" or "forgot password".
- **Tokens travel in the JSON body and the `Authorization` header, not in cookies.** The API is therefore not exposed to CSRF. Store tokens carefully on the client.
