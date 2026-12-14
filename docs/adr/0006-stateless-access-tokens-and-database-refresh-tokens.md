# 6. Stateless access tokens and database-backed rotating refresh tokens

Date: 2026-12-12

## Status

Accepted

## Context

The API needs authentication that is cheap on every request, can end a session, and limits the damage from a stolen token. The implementation is described in [Authentication](../architecture/authentication.md).

We looked at these options:

- **Server-side sessions or opaque tokens only.** Revocation is instant, but every request needs a store lookup and a hard dependency on that store.
- **Long-lived stateless JWTs.** No revocation at all.
- **A user lookup in the guard on every request.** Deletes and role changes take effect at once, at the cost of a database query per request. It is easy to add later.
- **argon2 or bcrypt for passwords.** Both need a native module. scrypt is built into Node and meets OWASP guidance at the chosen cost.

## Decision

We will use short-lived stateless access tokens plus database-backed refresh tokens that rotate.

- **Access token.** An HS256 JWT, 15 minutes by default, verified by signature only, with no database or Redis lookup per request. It carries `sub`, `email` and `role`.
- **Refresh token.** A JWT signed with a different secret. Its SHA-256 hash is stored in `refresh_tokens` with a family ID. It rotates on every use. Presenting an already-rotated token revokes its whole family (reuse detection). Rotation is an atomic compare-and-set, so concurrent use of one token has exactly one winner.
- **One-time tokens** for email verification and password reset are opaque random values, stored only as hashes and consumed with one conditional `UPDATE`.
- **Passwords** use scrypt from `node:crypto`, with the parameters stored in the hash.
- **Private by default.** `JwtAuthGuard` and `RolesGuard` are global, and routes opt out with `@Public()`.

## Consequences

Access tokens can't be revoked. A soft-deleted user, a role change or a logout stays effective on already-issued access tokens for up to `JWT_ACCESS_TTL` (15 minutes by default). Refreshing stops at once. The e2e suite documents this behaviour.

The `refresh_tokens` and `one_time_tokens` tables only grow. A purge job is up to whoever adopts the template.

Registration answers 409 for an existing email, which allows account enumeration. The throttle (10 requests per minute per IP) limits it. Login and forgot-password don't leak.

There are two secrets to manage and rotate. They must differ, be at least 32 characters long, and not contain `change-me` in production or staging.

We should revisit this if instant revocation becomes a requirement, by adding a lookup or deny-list to the guard. We should also revisit it if other services need to verify tokens, which would call for asymmetric keys (RS256 or EdDSA) and a JWKS endpoint.
