# Error handling

Every error response uses one shape: RFC 9457 Problem Details, served as `application/problem+json`. Successful responses are plain `application/json`.

## The response shape

The type is `ProblemDetails` in `src/common/dtos/problem-details.dto.ts`, built by `GlobalExceptionFilter`.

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

`type`, `title`, `status`, `detail` and `instance` come from the RFC. `code`, `timestamp` and `requestId` are this app's additions.

| Member      | Meaning                                                                                                |
| ----------- | ------------------------------------------------------------------------------------------------------ |
| `code`      | The stable, machine-readable value clients should switch on                                            |
| `type`      | `about:blank` for generic errors. For domain errors, `urn:problem:<area>:<reason>` derived from `code` |
| `requestId` | The ID on every log line of that request, so a client-reported error can be traced in the server logs  |

A few details:

- Domain errors use `<area>.<reason>` codes such as `auth.email_taken`, `todo.not_found` and `users.not_found`. A plain Nest `HttpException` gets `HTTP_ERROR`, validation failures get `VALIDATION_ERROR`, and anything unexpected gets `INTERNAL_ERROR`.
- `type` is a URN, not a URL. Nothing is served there, and consumers must not try to fetch it.
- The app accepts an incoming `x-request-id` only if it is a valid UUID. Otherwise it generates one.

Two kinds of error carry extra top-level members:

- **Validation failures** are **422**, not Nest's default 400. The global `ValidationPipe` throws a `ValidationException` (`src/common/error/validation.exception.ts`), and the filter recognises validation failures by that type. A `UnprocessableEntityException` you throw yourself is an ordinary 422 with code `HTTP_ERROR`. They have `code: VALIDATION_ERROR` and the title "Validation Failed", and add `errors`: a map from dotted property path to a list of messages, for example `{ "title": ["title must not be empty"] }`.
- **Failed health checks** are **503**: a `ServiceUnavailableException` that carries a Terminus result. Any other `ServiceUnavailableException` keeps its own message and code `HTTP_ERROR`. They add `checks`, the per-indicator result such as `{ "database": { "status": "down", ... } }`, so a caller can tell which dependency failed.

## One filter handles everything

`GlobalExceptionFilter` (`@Catch()`, registered as `APP_FILTER` in `AppModule`):

- Nest `HttpException`s keep their status and message. A `code` in the exception body selects the `type` and `title`.
- A health-check failure (a `ServiceUnavailableException` carrying a Terminus result) becomes the 503 above.
- Anything else becomes a generic 500 with the message "An unexpected error occurred." The original message and stack are never sent to the client.
- Every 5xx is logged at `error` level with its stack and `requestId`, for example `GET /api/todos failed with 500 (requestId=...)`. This filter doesn't log 4xx responses as errors.

## Throwing errors in your own code

For errors a client should handle in code, define a small file like `src/modules/auth/auth-errors.ts`, with a `code` and a message for each case, and throw it inside a standard exception:

```ts
throw new ConflictException(authErrors.emailTaken());
throw new NotFoundException(todoErrors.notFound(id));
```

For a one-off, a plain `new NotFoundException("...")` is fine and yields `code: "HTTP_ERROR"`. You never build the envelope yourself.

## Documenting errors

`@ApiCommonErrors()` adds the shared error responses to a controller's OpenAPI document. See [API documentation](../guides/api-documentation.md).
