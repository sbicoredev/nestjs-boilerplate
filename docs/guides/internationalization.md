# Internationalization

`InternationalizationModule` (`src/core/internationalization/`) wraps `nestjs-i18n`.

## How the locale is chosen

The resolvers run in this order (`resolvers` in `internationalization.module.ts`):

1. the `?lang=` query parameter
2. the `Accept-Language` header
3. the `x-lang` header

If none resolves to a known locale, the app falls back to `APP_FALLBACK_LANGUAGE` (default `en`).

## Translation files

Files live in `src/core/internationalization/i18n/<locale>/<namespace>.json`. For example, `i18n/en/app.json`:

```json
{ "ok": "Ok!" }
```

You refer to a key as `<namespace>.<key>`, here `app.ok`.

## Using translations

```ts
constructor(private readonly i18n: I18nService) {}

this.i18n.t("app.ok");
```

`AppService.getOk()` shows this pattern together with the request context, returning `{ requestId, message }`.

## Add a locale

1. Create `i18n/<locale>/` with the same namespace files and keys as the existing locale, with translated values.
2. That's it. The loader (`loaderOptions.path`) discovers locale directories on its own, and the resolvers pick the new one up when a request asks for it by code.

## Add a key

1. Add the key to the namespace file in **every** locale directory you support. Nothing checks that they stay in sync.
2. The typed key list regenerates itself. In development, the module writes `src/generated/i18n.generated.ts` and watches the JSON files. Don't edit that file by hand. It gives you compile-time checking on keys through `I18nPath`, instead of raw strings.
3. If it doesn't regenerate, restart `pnpm run start:dev`. The watcher runs inside the Nest process.

Type generation and watching are on only when `NODE_ENV=development`, because a container has no `src/` to write to.

## Namespaces

Use one file per domain, not one large `common.json`. As the app grows, add `i18n/<locale>/<your-domain>.json` and keep keys scoped to where they are used.
