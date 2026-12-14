# API documentation

OpenAPI documents are generated from your controllers and DTOs with `@nestjs/swagger` and served through the [Scalar](https://scalar.com) API reference UI. The setup is in `src/common/utils/setup-openapi.ts`.

## Where it is served

Scalar is mounted at `/docs` (`SWAGGER_PATH` in `src/common/constants/config.ts`) **only when `NODE_ENV=development`**. This happens in `configureApp()` in `src/app.setup.ts`. In every other environment `/docs` returns 404, and an e2e test asserts it. That's intentional: no docs UI and no full schema in production by default.

If you need docs in staging, gate them on an explicit variable instead of widening the environment check.

Only the docs path gets the permissive Helmet CSP that Scalar needs (`DOCS_HELMET_OPTIONS`). The rest of the API keeps the strict one (`API_HELMET_OPTIONS`, both in `src/common/constants/security.ts`). If you mount the docs somewhere else, re-check that.

## Authentication in the docs

`setupOpenApi()` registers three security schemes:

| Scheme         | Type               | Notes                     |
| -------------- | ------------------ | ------------------------- |
| `accessToken`  | Bearer JWT         | what protected routes use |
| `refreshToken` | Bearer JWT         |                           |
| `apiKey`       | `x-api-key` header | currently unused          |

Protected controllers declare their scheme and the shared error responses:

```ts
@ApiBearerAuth("accessToken")
@ApiCommonErrors()
@Controller("todos")
export class TodoController {}
```

In the Scalar UI, use "Authorize" with the `accessToken` from `POST /api/auth/login`. Public routes (`@Public()`) leave out `@ApiBearerAuth`.

## Document a new endpoint

Use the standard `@nestjs/swagger` decorators: `@ApiTags()`, `@ApiOperation()`, `@ApiProperty()` on DTOs and `@ApiResponse()` for non-default responses. `TodoController` and `CreateTodoDto` show the minimum, which is `@ApiTags` and `@ApiProperty` with an `example`.

List endpoints add `@ApiPaginatedResponse(Dto)` from `src/common/dtos`, so the `{ data, meta }` envelope is documented.

## Versioning

Versioning is URI-based, with `VERSION_NEUTRAL` as the default (`enableVersioning()` in `configureApp()`). A route without an explicit `@Controller({ version: "1" })` is reachable without a version prefix. Add versions when you need to make a breaking change to an existing route, not on day one.
