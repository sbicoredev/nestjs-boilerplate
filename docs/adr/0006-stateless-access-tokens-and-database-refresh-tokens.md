# ADR 0006: Stateless access tokens, database-backed rotating refresh tokens

- **Status**: Accepted
- **Date**: 2026-12-12

## Context

The API needs authentication that is cheap per request, can end a session, and limits the
damage of a stolen token. Details of the implementation are in
[Authentication](../authentication.md).

## Decision

- **Access token**: HS256 JWT, 15 minutes by default, verified by signature only (no
  database or Redis lookup per request). Carries `sub`, `email`, `role`.
- **Refresh token**: a JWT signed with a **different secret**, whose SHA-256 is stored in
  `refresh_tokens` with a family id. Rotated on every use. An already-rotated token
  presented again revokes its whole family (reuse detection). Rotation uses an atomic
  compare-and-set so concurrent use of one token yields exactly one winner.
- **One-time tokens** (email verification, password reset) are opaque random values,
  stored only as hashes, consumed with a single conditional `UPDATE`.
- Passwords use scrypt from `node:crypto`, with parameters stored in the hash.
- Everything is private by default: `JwtAuthGuard` and `RolesGuard` are global; routes opt
  out with `@Public()`.

## Alternatives considered

- **Server-side sessions / opaque tokens only** - instant revocation, but a store lookup
  on every request and a hard dependency on that store.
- **Long-lived stateless JWTs** - no revocation at all.
- **Per-request user lookup in the guard** - instant effect of deletes and role changes,
  at the cost of a database query on every request; easy to add later.
- **argon2 / bcrypt** - need a native module; scrypt is built in and meets OWASP guidance
  at the chosen cost.

## Consequences

- **Deleted-user lag.** Access tokens cannot be revoked. A soft-deleted user, a role
  change or a logout stays effective on already-issued access tokens for up to
  `JWT_ACCESS_TTL` (15 minutes by default). Refresh stops at once. The e2e suite documents
  this ("a still-valid access token keeps working until it expires").
- The `refresh_tokens` and `one_time_tokens` tables only grow; a purge job is the
  adopter's responsibility.
- Registration answers 409 for an existing email, which allows account enumeration
  (throttled to 10 requests/minute/IP). Login and forgot-password do not leak.
- Two secrets to manage and rotate; they must differ and be at least 32 characters, and
  placeholders containing `change-me` are refused in production and staging.

## Revisit when

Instant revocation becomes a requirement (add a lookup or deny-list to the guard), or when
asymmetric keys are needed so other services can verify tokens (switch to RS256/EdDSA with
a JWKS endpoint).
