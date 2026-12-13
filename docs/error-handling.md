# Error Handling

## The Problem Details envelope (RFC 9457)

Every error response is served as `application/problem+json` with this shape
(`common/dtos/problem-details.dto.ts`, built by `GlobalExceptionFilter`):

```json
{
  "type": "urn:problem:auth:invalid-token",
  "title": "Invalid Token",
  "status": 401,
  "detail": "The access token is invalid or has expired",
  "instance": "/api/auth/me",
  "code": "auth.invalid_token",
  "timestamp": "2026-12-12T12:00:00.000Z",
  "requestId": "018f0000-0000-7000-8000-000000000000"
}
```

`type`, `title`, `status`, `detail` and `instance` are RFC 9457's own members; `code`,
`timestamp` and `requestId` are this app's extensions.

- **`code`** is the stable machine-readable value clients should switch on. Domain errors
  use `<area>.<reason>` (`auth.email_taken`, `todo.not_found`, `users.not_found`); a plain
  Nest `HttpException` gets `HTTP_ERROR`, validation `VALIDATION_ERROR`, anything
  unexpected `INTERNAL_ERROR`.
- **`type`** is `about:blank` for generic errors, and `urn:problem:<area>:<reason>` derived
  from `code` for domain errors (a URN, not a URL: nothing is served there and consumers
  must not dereference it).
- **`requestId`** is the id on every log line of that request, so a client-reported error
  can be grepped to its server-side trail. The app accepts an incoming `x-request-id` only
  if it is a valid UUID; otherwise it generates one.
- Two kinds of error carry extra top-level members:
  - **Validation failures** (422, not Nest's default 400; `code: VALIDATION_ERROR`,
    title "Validation Failed") add `errors`, a map of dotted property path to a list of
    messages, e.g. `{ "title": ["title must not be empty"] }`.
  - **Failed health checks** (503) add `checks`, the per-indicator result
    (`{ "database": { "status": "down", ... } }`), so a caller can tell which dependency
    failed.

2xx responses are untouched: plain `application/json`.

## One filter

`GlobalExceptionFilter` (`@Catch()`, registered as `APP_FILTER` in `AppModule`) handles
everything:

- Nest `HttpException`s keep their status and message; a `code` carried in the exception
  body (see below) selects the `type` and `title`.
- A health-check failure (`ServiceUnavailableException` carrying a Terminus result) becomes
  the 503 above.
- Anything else becomes a generic 500 `"An unexpected error occurred."`. The original
  message and stack are **never** sent to the client.
- **Every 5xx is logged with its stack and `requestId`**
  (`GET /api/todos failed with 500 (requestId=...)`), at `error` level; 4xx are not logged
  as errors by this filter.

## Throwing errors in your own code

For errors a client should handle programmatically, define a small module like
`modules/auth/auth-errors.ts` (a `code` plus a message) and throw it inside a standard
exception:

```ts
throw new ConflictException(authErrors.emailTaken());
throw new NotFoundException(todoErrors.notFound(id));
```

For one-off cases a plain `new NotFoundException("...")` is fine; it yields
`code: "HTTP_ERROR"`. You never build the envelope yourself.
