# Email

How to send an email, add a template and choose a provider.

## Send an email

Request code doesn't call `EmailService` directly. It enqueues a job, and a worker sends it with retries. See [Queues](../architecture/queues.md) and [ADR 8](../adr/0008-bullmq-email-queue.md).

```ts
constructor(private readonly emailQueue: EmailQueue) {}

const queued = await this.emailQueue.enqueue({
  to: user.email,
  subject: "Reset your password",
  template: "reset-password",
  context: { name, appName, actionUrl, expiresIn },
});
```

`enqueue()` fails open. If Redis doesn't accept the job within 3 seconds, it logs a warning and returns `false` instead of failing the request.

`EmailService.send()` is what the worker (`EmailProcessor`) calls. It sends synchronously through the configured transport and throws on failure after logging, which is what makes BullMQ retry (5 attempts, exponential backoff from 5 seconds). It never logs the recipient address.

## Templates

Handlebars templates live in `src/core/email/templates/`: `index.hbs`, `verify-email.hbs` and `reset-password.hbs`.

Templates render in Handlebars **strict mode** and require `name`, `appName`, `actionUrl` and `expiresIn` (`EmailActionContext`). A missing variable fails the job instead of producing a broken email.

The `template` option is typed against `EMAIL_TEMPLATE_MAP` in `src/common/constants/mappings.ts`. To add a template:

1. Add an entry to `EMAIL_TEMPLATE_MAP`.
2. Add a matching `.hbs` file in `src/core/email/templates/`.

That keeps template names checked at compile time instead of being free strings.

`nest build` copies the templates and the i18n JSON into `dist/` as assets (`nest-cli.json`), so the Docker image needs no extra `COPY` step. If you add another assets directory, add it to `nest-cli.json` as well. CI checks that `dist/core/email/templates/verify-email.hbs` exists after a build.

## Providers

Set `EMAIL_PROVIDER` (`src/configs/email.config.ts`). It is resolved to a Nodemailer transport in `src/core/email/resolve-transport.ts`.

| Provider         | How it works                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `smtp` (default) | Uses `SMTP_URL`. Locally that is Mailpit, so nothing is really delivered. Required in production and staging                   |
| `sendgrid`       | Goes through SendGrid's SMTP relay (`smtp.sendgrid.net:465`), authenticated with `SENDGRID_API_KEY`. No SendGrid SDK is needed |

Both providers get explicit timeouts: `SMTP_CONNECT_TIMEOUT` for the connection and greeting, and `SMTP_SOCKET_TIMEOUT` for an idle connected socket. Nodemailer's own defaults are 2 and 10 minutes, long enough for an unreachable mail server to tie up every worker slot.

`SENDGRID_API_KEY` is required when the provider is `sendgrid`. In production, also set `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME` and `FRONTEND_URL`, since the links in emails point there.

Queued job payloads hold the recipient and a one-time-token link in clear text in Redis. See [Queues](../architecture/queues.md#security).

## Local development

`make docker-up` starts Mailpit. The `.env.example` default `SMTP_URL=smtp://localhost:1025` points at it, and every email the app sends shows up in the web UI at <http://localhost:8025> instead of being delivered.
