# 5. TypeScript 7 for type-checking, TypeScript 6 for the Nest CLI build

Date: 2026-12-12

## Status

Accepted

## Context

TypeScript 7 is the native compiler. Its type-checking is much faster, but it isn't a drop-in replacement for the JavaScript `typescript` package that tools import. The Nest CLI (`nest build`) calls the compiler through that package's API, and the build relies on `experimentalDecorators` and `emitDecoratorMetadata` output for dependency injection.

We want TypeScript 7's speed where it is safe, without betting the production build on it. The alternatives were:

- **TypeScript 6 only.** No risk, but we give up the faster type-check.
- **TypeScript 7 only.** Rejected for now. The Nest CLI and other tools need the JavaScript compiler API, and decorator-metadata emit, which DI depends on, is the last thing we want to change at the same time as the compiler.
- **Building with `tsc` 7 directly instead of `nest build`.** This would drop the asset copying and the `~/` path rewriting that the CLI does.

## Decision

We will install both compilers under different names in `package.json`:

```json
"typescript": "npm:@typescript/typescript6@^6.0.2",
"@typescript/native": "npm:typescript@^7.0.2"
```

- `tsc` is TypeScript 7 and runs the type-check (`pnpm run typecheck`), which covers `src/` and `test/` through `tsconfig.test.json`.
- `tsc6`, and the `typescript` module that tools import, are TypeScript 6. The Nest CLI uses it for `pnpm run build`, which produces `dist/`.
- Tests run through SWC (`unplugin-swc`), and `tsx` runs migrations and seeds in development. Neither needs either compiler.

Check which compiler you are running with `pnpm exec tsc -v` (7.x) and `pnpm exec tsc6 -v` (6.x). A global `tsc` can shadow both on `PATH`, so CI prints the version before type-checking.

## Consequences

Type errors are found by a different compiler than the one that emits `dist/`. A construct accepted by one and rejected by the other fails only one of `typecheck` and `build`. CI runs both on every pull request.

There are two compiler packages in `devDependencies`, one of them aliased. That is unusual, and this ADR is its explanation. Dependabot may propose bumping either alias independently.

We should revisit this once the Nest CLI and the other build tools support TypeScript 7 officially. Then collapse the two into a single `typescript` dependency and retire this ADR.
