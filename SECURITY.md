# Security policy

## Reporting a vulnerability

Please don't open a public issue for a security problem. Report it privately through GitHub's "Report a vulnerability" option on this repository's Security tab. Include what you found, how to reproduce it and the impact you expect.

## Supported versions

Only the latest commit on `main` receives security fixes.

## What is built in

The boilerplate ships with these controls:

- every route private unless marked `@Public()`,
- short-lived access tokens and rotating, hashed refresh tokens,
- scrypt password hashing,
- strict rate limits on credential endpoints,
- a strict Helmet CSP for the API,
- closed CORS by default,
- an explicit trusted-proxy setting,
- placeholder secrets refused in production and staging.

You must still configure `APP_TRUST_PROXY`, `APP_CORS_ORIGINS`, the JWT secrets, database TLS and a private, authenticated Redis for each environment. [Security](docs/operations/security.md) has the full list of controls, the settings explained, the known trade-offs and a production checklist. [Authentication](docs/architecture/authentication.md) covers the token model.
