# Adding a Feature Module

`modules/todo/` is a working reference implementation — copy its shape
for a new feature rather than starting from a blank `nest g module`.

## Structure

```text
src/modules/<feature>/
├── dto/
│   ├── create-<feature>.dto.ts
│   ├── update-<feature>.dto.ts
│   └── list-<feature>-query.dto.ts   # extends PaginationQueryDto
├── entities/
│   └── <feature>.entity.ts
├── <feature>.controller.ts
├── <feature>-errors.ts
├── <feature>.controller.spec.ts
├── <feature>.service.ts
├── <feature>.service.spec.ts
└── <feature>.module.ts
```

## Step by step

1. **Entity** (`entities/<feature>.entity.ts`) — a plain TypeORM entity.
   No manual registration needed anywhere global (`autoLoadEntities: true`
   — see [Database](./database.md#adding-an-entity)).

2. **DTOs** (`dto/`) — `class-validator` decorators for input validation,
   `@nestjs/swagger`'s `@ApiProperty()` for docs. Use `PartialType()` for
   the update DTO rather than duplicating fields (`UpdateTodoDto` extends
   `PartialType(CreateTodoDto)`). Trim/transform user input where
   correctness depends on it (see `CreateTodoDto`'s title-trimming
   `@Transform`, which prevents a whitespace-only string slipping past
   `@IsNotEmpty()`).

3. **Service** (`<feature>.service.ts`) — inject the repository via
   `@InjectRepository()`, and `CacheService` if this resource benefits
   from caching (see [Caching](./caching.md#the-invalidation-pattern-todoservice)
   for the exact pattern: cache successes, not 404s, keys include the owner id;
   invalidate explicitly on every write). Throw standard `HttpException` subclasses
   for error cases — see [Error Handling](./error-handling.md).

4. **Controller** (`<feature>.controller.ts`) — thin: validate via DTOs
   (handled automatically by the global pipe), delegate to the service,
   return its result directly. Add `@ParseUUIDPipe` (or another
   appropriate pipe) on any `:id` route param so a malformed id 400s
   cleanly instead of reaching the repository as a raw, un-typed string.
   Nothing is cached over HTTP unless you add `@HttpCache()`
   (see [Caching](./caching.md#http-response-caching-httpcache)); do not combine it
   with service-level caching of the same data.

5. **Module** (`<feature>.module.ts`) — `TypeOrmModule.forFeature([Entity])`,
   register the controller and service. `CacheService` doesn't need
   importing — `CacheModule` is `@Global()`.

6. **Register it** in `app.module.ts`'s `imports: [...]`.

7. **Tests** — a `.spec.ts` next to each controller/service, mocking the
   layer below (mock the service in the controller spec, mock the
   repository in the service spec). See `todo.controller.spec.ts` /
   `todo.service.spec.ts`.

8. **Migration** — `make migration-gen` once the entity exists (see
   [Database](./database.md#writing-a-migration)); review the
   generated SQL before committing.

## Conventions the reference module follows

- **Private by default.** Every route needs a valid access token unless marked `@Public()`.
  Restrict with `@Roles("admin")`; read the caller with `@CurrentUser()`
  ([Authentication](./authentication.md)).
- **Owner scoping.** `TodoService` methods take the owner id and only ever query that
  owner's rows; someone else's record answers 404, like a missing one.
- **Pagination.** List endpoints take `PaginationQueryDto` (page, limit up to 100, sort,
  order), return `Paginated<T>` (`{ data, meta }`) built with `paginate()`, and document it
  with `@ApiPaginatedResponse()` (`src/common/dtos`). Whitelist the sortable columns.
- **Entities** extend `BaseEntity` (UUIDv7 id, timestamps, soft delete) and declare an
  explicit `type` on every column.
- **Soft delete** with `softDelete`/`softRemove`; reads exclude deleted rows by default.
- **Domain errors** use a small `<feature>-errors.ts` with stable `code` values.
- **Cache** the detail view in the service with `CacheService` (keys include the owner
  id); do not cache lists. For public read-mostly GETs you can opt a route in with
  `@HttpCache()` instead ([Caching](./caching.md)).
- **Return entities from services**; the controller maps them to response DTOs and
  `ClassSerializerInterceptor` applies `@Exclude()`.
- An empty `PATCH {}` must be a no-op that returns the unchanged record, not a 500.
- Need to send email or do slow work? Enqueue a job ([Queues](./queues.md)) rather than
  doing it inside the request.

## What NOT to copy from `todo`

- It is a toy resource: model your domain properly instead of copying its fields.
- Its detail cache is per owner. A resource shared between users needs a different key and
  invalidation story.
