# Adding a feature module

`src/modules/todo/` is a working reference. Copy its shape rather than starting from a blank `nest g module`.

## Structure

```text
src/modules/<feature>/
├── dto/
│   ├── create-<feature>.dto.ts
│   ├── update-<feature>.dto.ts
│   └── list-<feature>-query.dto.ts    extends PaginationQueryDto
├── entities/
│   └── <feature>.entity.ts
├── <feature>.controller.ts
├── <feature>.controller.spec.ts
├── <feature>-errors.ts
├── <feature>.service.ts
├── <feature>.service.spec.ts
└── <feature>.module.ts
```

## Steps

1. **Entity.** A plain TypeORM entity extending `BaseEntity`, with an explicit `type` on every column. Nothing needs registering globally, because `autoLoadEntities` is on. See [Database and migrations](database-and-migrations.md#add-or-change-an-entity).

2. **DTOs.** Use `class-validator` decorators for input and `@ApiProperty()` for the OpenAPI docs. Build the update DTO with `PartialType()` instead of repeating fields, as `UpdateTodoDto` does with `PartialType(CreateTodoDto)`. Trim input where correctness depends on it. `CreateTodoDto` trims the title with `@Transform`, so a whitespace-only string can't get past `@IsNotEmpty()`.

3. **Service.** Inject the repository with `@InjectRepository()`. If the resource benefits from caching, inject `CacheService` and follow the [invalidation pattern](../architecture/caching.md#the-invalidation-pattern): cache successes only, include the owner id in the key, and invalidate on every write. Throw standard `HttpException` subclasses for failures. See [Error handling](../architecture/error-handling.md).

4. **Controller.** Keep it thin. The global pipe validates DTOs, so delegate to the service and return its result. Put `ParseUUIDPipe` on every `:id` parameter, so a malformed id fails cleanly instead of reaching the repository as an untyped string. Nothing is cached over HTTP unless you add `@HttpCache()`. Don't combine that with service-level caching of the same data.

5. **Module.** Add `TypeOrmModule.forFeature([Entity])` and register the controller and service. `CacheService` needs no import, because `CacheModule` is global.

6. **Register it** in the `imports` array of `src/app.module.ts`.

7. **Tests.** Put a `.spec.ts` next to the controller and the service. Mock the service in the controller spec and the repository in the service spec. `todo.controller.spec.ts` and `todo.service.spec.ts` are the examples.

8. **Migration.** Run `make migration-gen NAME=add-<feature>` once the entity exists, and review the SQL. See [Database and migrations](database-and-migrations.md#write-a-migration).

9. **Docs.** Add the new routes to [Routes and endpoints](../reference/routes.md) and, if you added tables, to [Database schema](../reference/database-schema.md).

## Conventions the reference module follows

- Private by default. Every route needs a valid access token unless it is `@Public()`. Restrict with `@Roles("admin")` and read the caller with `@CurrentUser()`. See [Authentication](../architecture/authentication.md).
- Owner scoping. Service methods take the owner id and only query that owner's rows. Someone else's record answers 404, the same as a missing one.
- Pagination. List endpoints take `PaginationQueryDto` (page up to 10,000, limit up to 100, order) and return `Paginated<T>` (`{ data, meta }`) built with `paginate()`. Document it with `@ApiPaginatedResponse()` from `src/common/dtos`. The base class has no `sort`: declare your own with `@IsIn([...allowed columns])`, and pass the query to `paginationOrder()` for `order`, which adds an `id` tiebreaker so pages stay stable. A DTO without `sort` doesn't compile there.
- Entities extend `BaseEntity` and declare an explicit `type` on every column.
- Soft delete with `softDelete` or `softRemove`. Reads exclude deleted rows by default.
- Domain errors live in a small `<feature>-errors.ts` with stable `code` values.
- Caching. Cache the detail view in the service with `CacheService`, and don't cache lists. For public, read-mostly GETs you can opt a route in with `@HttpCache()` instead.
- Services return entities. The controller maps them to response DTOs, and `ClassSerializerInterceptor` applies `@Exclude()`.
- An empty `PATCH {}` is a no-op that returns the unchanged record, not a 500.
- Slow work goes to a queue. If a request needs to send email or do anything slow, enqueue a job instead. See [Queues](../architecture/queues.md).

## What not to copy from `todo`

- It is a toy resource. Model your own domain instead of reusing its fields.
- Its detail cache is per owner. A resource shared between users needs a different key and a different invalidation plan.
