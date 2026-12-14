## What and why

<!-- What does this change, and why? Link the issue if there is one. -->

## How it was tested

<!-- Unit or e2e tests added? Anything you checked by hand? -->

## Checklist

- [ ] `make check` passes (lint, typecheck, unit tests)
- [ ] Changed behaviour has tests (unit, or e2e for HTTP behaviour)
- [ ] Commits follow [Conventional Commits](https://www.conventionalcommits.org/)
- [ ] New environment variables are in the config class, `.env.example`, `.env.test.local.example` and `docs/reference/environment-variables.md`
- [ ] Schema changes include a reviewed migration (`make migration-gen NAME=...`)
- [ ] Docs in `docs/` are updated if behaviour, config or commands changed
- [ ] An ADR under `docs/adr/` is added if this is a significant, hard-to-reverse decision
- [ ] No secrets, tokens or personal data in code, logs or fixtures

## Examples (optional)

<!-- Request and response bodies, curl commands or screenshots. -->
