# API Documentation

## Scalar (dev-only)

OpenAPI docs are generated from your controllers/DTOs (`@nestjs/swagger`
decorators) and served through [Scalar](https://scalar.com)'s API
reference UI (`common/utils/setup-openapi.ts`), mounted at `/docs`
(`SWAGGER_PATH`, `common/constants/config.ts`).

This is **only mounted when `NODE_ENV=development`** (`configureApp()` in
`src/app.setup.ts`). In every other environment `/docs` is a 404 (asserted by an e2e
test). That is deliberate: no docs UI or full schema in production by default. If you need
docs in staging, gate it on an explicit env var rather than widening the check. Only the
docs path gets the permissive Helmet CSP Scalar needs (`DOCS_HELMET_OPTIONS`); the rest of
the API keeps the strict one (`API_HELMET_OPTIONS`, `common/constants/security.ts`).

There is a single OpenAPI source, generated from the controllers and DTOs; nothing else
feeds the UI.

## Authentication in the docs

`setupOpenApi()` registers three security schemes: `accessToken` (Bearer JWT),
`refreshToken` (Bearer JWT) and `apiKey` (`x-api-key` header, currently unused). Protected
controllers declare their scheme and the shared error responses:

```ts
@ApiBearerAuth("accessToken")
@ApiCommonErrors()
@Controller("todos")
export class TodoController {}
```

In the Scalar UI use "Authorize" with the `accessToken` from `POST /api/auth/login`.
Public routes (`@Public()`) simply omit `@ApiBearerAuth`.

## Documenting a new endpoint

Standard `@nestjs/swagger` decorators — `@ApiTags()`, `@ApiOperation()`,
`@ApiProperty()` on DTOs, `@ApiResponse()` for non-default responses.
`TodoController`/`CreateTodoDto` are the reference for the minimal set
(`@ApiTags`, `@ApiProperty` with an `example`). List endpoints add
`@ApiPaginatedResponse(Dto)` (`src/common/dtos`) so the `{ data, meta }` envelope is
documented.

## Versioning

URI-based (`app.enableVersioning({ type: VersioningType.URI, defaultVersion:
VERSION_NEUTRAL })` in `configureApp()` in `src/app.setup.ts`) — routes without an explicit
`@Controller({ version: "1" })` are reachable unversioned; add a version
once you need to introduce a breaking change to an existing route rather
than from day one.
