# Email

## Sending an email

Request code does **not** call `EmailService` directly. It enqueues a job and a worker
sends it, with retries ([Queues](./queues.md), [ADR-0008](./adr/0008-bullmq-email-queue.md)):

```ts
constructor(private readonly emailQueue: EmailQueue) {}

const queued = await this.emailQueue.enqueue({
  to: user.email,
  subject: "Reset your password",
  template: "reset-password",
  context: { name, appName, actionUrl, expiresIn },
});
```

`enqueue()` is fail-open: if Redis does not accept the job within 3 seconds it logs a
warning and returns `false` instead of failing the request. `EmailService.send()` is what
the worker (`EmailProcessor`) calls: it sends synchronously through the configured
transport and throws on failure (after logging), which makes BullMQ retry (5 attempts,
exponential backoff from 5 s).

## Templates

Handlebars templates live in `core/email/templates/*.hbs`:
`index.hbs`, `verify-email.hbs`, `reset-password.hbs`. Templates render in Handlebars
**strict mode** and require `name`, `appName`, `actionUrl` and `expiresIn`
(`EmailActionContext`): a missing variable fails the job instead of producing a broken
email. The `template` option is typed against `EMAIL_TEMPLATE_MAP`
(`common/constants/mappings.ts`) — add a new entry there and a matching
`.hbs` file to add a template; this keeps template names compile-time
checked instead of stringly-typed.

`nest build` copies the templates (and the i18n JSON) into `dist/` as assets
(`nest-cli.json`), so the Docker image needs no extra copy step; if you add another assets
directory, add it to `nest-cli.json` too. `pnpm run build` followed by a check that
`dist/core/email/templates/verify-email.hbs` exists is part of CI.

## Providers

Configured via `EMAIL_PROVIDER` (`configs/email.config.ts`), resolved to
a Nodemailer transport in `core/email/resolve-transport.ts`:

| Provider         | How it works                                                                                                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `smtp` (default) | `SMTP_URL` directly as the transport. Local dev uses Mailpit (`docker-compose.yaml`) — no real email sent, view at `http://localhost:8025`.                                           |
| `sendgrid`       | Routed through SendGrid's **SMTP relay** (`smtp.sendgrid.net:465`, authenticated with `SENDGRID_API_KEY`) — no SendGrid SDK dependency needed, since it's "just" SMTP under the hood. |

Queued job payloads contain the recipient and a one-time-token link in clear text in Redis
([Queues](./queues.md#security)); `EmailService` deliberately never logs the recipient.

## Local development

`make docker-up` starts Mailpit — point `SMTP_URL=smtp://localhost:1025` (the
`.env.example` default) at it, and every email your app sends shows up in
Mailpit's web UI instead of actually being delivered.
