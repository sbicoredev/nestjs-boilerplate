import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { ConditionalModule } from "@nestjs/config";
import { MailerModule } from "@nestjs-modules/mailer";
import { HandlebarsAdapter } from "@nestjs-modules/mailer/adapters/handlebars.adapter";

import { readBooleanEnv } from "~/common/utils/parse-boolean.js";
import type { Configurations } from "~/configs/configurations.js";
import { emailConfig } from "~/configs/email.config.js";

import { EMAIL_QUEUE } from "./email.constants.js";
import { EmailProcessor } from "./email.processor.js";
import { EmailQueue } from "./email.queue.js";
import { EmailService } from "./email.service.js";
import { resolveTransport } from "./resolve-transport.js";

/**
 * Consumer half of the email queue, split into its own module so it can be
 * switched off with QUEUE_WORKER_ENABLED=false (API-only replicas). It owns
 * EmailService, the only code that talks to the mail server: application code
 * enqueues through EmailQueue and never sends directly.
 */
@Module({
  providers: [EmailProcessor, EmailService],
})
class EmailWorkerModule {}

@Module({
  imports: [
    BullModule.registerQueue({ name: EMAIL_QUEUE }),
    MailerModule.forRootAsync({
      inject: [emailConfig.KEY],
      useFactory: (emailConfigs: Configurations["email"]) => ({
        transport: resolveTransport(emailConfigs),
        defaults: {
          from: {
            name: emailConfigs.fromName,
            address: emailConfigs.fromAddress,
          },
        },
        template: {
          dir: `${import.meta.dirname}/templates`,
          adapter: new HandlebarsAdapter(),
          options: {
            strict: true,
          },
        },
      }),
    }),
    ConditionalModule.registerWhen(
      EmailWorkerModule,
      (env: NodeJS.ProcessEnv) =>
        readBooleanEnv(env, "QUEUE_WORKER_ENABLED", true)
    ),
  ],
  providers: [EmailQueue],
  exports: [EmailQueue],
})
export class EmailModule {}
