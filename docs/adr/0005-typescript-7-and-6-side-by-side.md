# ADR 0005: TypeScript 7 for type-checking, TypeScript 6 for the Nest CLI build

- **Status**: Accepted
- **Date**: 2026-12-12

## Context

TypeScript 7 is the native compiler: much faster type-checking, but not a drop-in
replacement for the JavaScript `typescript` package that tooling imports. The Nest CLI
(`nest build`) calls the compiler through that package's API, and the build relies on
`experimentalDecorators` / `emitDecoratorMetadata` output for dependency injection.
We want the speed of TS 7 where it is safe, without betting the production build on it.

## Decision

Both are installed, under different names (`package.json`):

```json
"typescript": "npm:@typescript/typescript6@^6.0.2",
"@typescript/native": "npm:typescript@^7.0.2"
```

- `tsc` is **TypeScript 7** and runs the type-check (`pnpm run typecheck`, which covers
  `src/` and `test/` through `tsconfig.test.json`).
- `tsc6` and the `typescript` module that tools import are **TypeScript 6**. The Nest CLI
  uses it for `pnpm run build`, which produces `dist/`.
- Tests run through SWC (`unplugin-swc`), `tsx` runs migrations and seeds in development;
  neither needs either compiler.

Always check which one you are running with `pnpm exec tsc -v` (7.x) and
`pnpm exec tsc6 -v` (6.x). A globally installed `tsc` can shadow both on `PATH`; CI
prints the version before type-checking for that reason.

## Alternatives considered

- **TypeScript 6 only** - zero risk, but gives up the faster type-check.
- **TypeScript 7 only** - rejected for now: the Nest CLI and other tools need the
  JavaScript compiler API, and the decorator-metadata emit that DI depends on is the part
  we least want to change at the same time as the compiler.
- **Building with `tsc` 7 directly instead of `nest build`** - would drop the asset
  copying and `~/` path rewriting the CLI does.

## Consequences

- Type errors are found by a different compiler than the one that emits `dist/`. A
  construct accepted by one and rejected by the other would show up as a failure in only
  one of `typecheck` and `build`; CI runs both on every PR.
- Two compiler packages in `devDependencies`, one of them aliased: unusual, and worth the
  comment this ADR provides.
- Dependabot may propose bumping either alias independently.

## Revisit when

The Nest CLI (and the other tools in the build) support TypeScript 7 officially. Then
collapse the aliases into a single `typescript` dependency and delete this ADR's setup.
