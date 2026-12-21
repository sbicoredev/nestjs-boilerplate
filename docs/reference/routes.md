# Routes and endpoints

Every route the app serves. Paths under `/api` use `APP_ROUTE_PREFIX`. Versioning is URI-based with a neutral default, so these paths work without a version.

Access levels: **public** needs no token, **user** needs a valid access token, **admin** needs an access token with the `admin` role. See [Authentication](../architecture/authentication.md).

All errors use the [Problem Details shape](../architecture/error-handling.md). The status codes below are the success codes.

## App

| Method and path | Access | Success | Description                                                                 |
| --------------- | ------ | ------- | --------------------------------------------------------------------------- |
| `GET /api`      | public | 200     | Returns `{ requestId, message }`. A smoke test for request context and i18n |

## Auth

All credential endpoints are limited to 10 requests per minute per client IP and route.

| Method and path                      | Access | Success | Description                                                                                                                                        |
| ------------------------------------ | ------ | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/register`            | public | 201     | Body: `email`, `password` (10 to 128 characters), `name`. 409 `auth.email_taken` if the address exists. Queues a verification email                |
| `POST /api/auth/login`               | public | 200     | Returns `accessToken`, `refreshToken`, `tokenType`, `expiresIn` and `user`. 401 `auth.invalid_credentials` for a wrong password or unknown account |
| `POST /api/auth/refresh`             | public | 200     | Body: `refreshToken`. Rotates it and returns a new pair and the user                                                                               |
| `POST /api/auth/logout`              | public | 204     | Body: `refreshToken`. Revokes the session. Idempotent                                                                                              |
| `GET /api/auth/me`                   | user   | 200     | The signed-in user                                                                                                                                 |
| `POST /api/auth/verify-email`        | public | 204     | Body: `token` from the emailed link. One use only                                                                                                  |
| `POST /api/auth/resend-verification` | user   | 202     | Sends a new link and invalidates the previous one. Does nothing if already verified                                                                |
| `POST /api/auth/forgot-password`     | public | 202     | Always 202, whether or not the address has an account                                                                                              |
| `POST /api/auth/reset-password`      | public | 204     | Body: `token`, `password`. Revokes every session of the user                                                                                       |

## Users

| Method and path         | Access | Success | Description                                                                       |
| ----------------------- | ------ | ------- | --------------------------------------------------------------------------------- |
| `GET /api/users`        | admin  | 200     | Paginated list. Supports `page`, `limit`, `sort` and `order`                      |
| `GET /api/users/:id`    | admin  | 200     | One user. 404 `users.not_found` if missing                                        |
| `DELETE /api/users/:id` | admin  | 200     | Soft-deletes the user and returns it. 400 `users.cannot_delete_self` if it is you |

## Todos

The reference feature. Every route is scoped to the signed-in user, and another user's todo answers 404.

| Method and path         | Access | Success | Description                                                                                                                    |
| ----------------------- | ------ | ------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `POST /api/todos`       | user   | 201     | Create a todo                                                                                                                  |
| `GET /api/todos`        | user   | 200     | Paginated list. Supports `page`, `limit`, `order`, `sort` (`createdAt`, `updatedAt`, `title`, `isCompleted`) and `isCompleted` |
| `GET /api/todos/:id`    | user   | 200     | One todo, served from the cache when possible. 404 `todo.not_found` if missing                                                 |
| `PATCH /api/todos/:id`  | user   | 200     | Partial update. An empty body is a no-op that returns the todo unchanged                                                       |
| `DELETE /api/todos/:id` | user   | 200     | Soft-deletes the todo and returns it                                                                                           |

## Pagination

List endpoints take `PaginationQueryDto`: `page` (default 1, at most 10,000), `limit` (default 20, at most 100) and `order` (`asc` or `desc`, default `desc`). Each resource declares and whitelists its own `sort` field. Rows that tie on it are ordered by `id`. They return `{ data, meta }`.

## Probes

Served at the server root, outside `APP_ROUTE_PREFIX`. All three are public and never rate limited. See [Observability](../operations/observability.md#health-checks).

| Method and path | Checks                                 | Use for                    | Failure |
| --------------- | -------------------------------------- | -------------------------- | ------- |
| `GET /livez`    | nothing, returns `{ "status": "ok" }`  | liveness probe             | none    |
| `GET /readyz`   | Postgres                               | readiness probe            | 503     |
| `GET /health`   | Postgres, Redis (rate limiter), memory | diagnostics and dashboards | 503     |

## API docs

| Path    | Access | Description                                                    |
| ------- | ------ | -------------------------------------------------------------- |
| `/docs` | public | Scalar API reference. Mounted only when `NODE_ENV=development` |
