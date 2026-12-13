import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { ConditionalModule } from "@nestjs/config";
import { MailerModule } from "@nestjs-modules/mailer";
import { HandlebarsAdapter } from "@nestjs-modules/mailer/adapters/handlebars.adapter";

import type { Configurations } from "~/common/types.js";
import { emailConfig } from "~/configs/email.config.js";

import { EMAIL_QUEUE } from "./email.constants.js";
import { EmailProcessor } from "./email.processor.js";
import { EmailQueue } from "./email.queue.js";
import { EmailService } from "./email.service.js";
import { resolveTransport } from "./resolve-transport.js";

const WORKER_DISABLED_VALUES = new Set(["false", "0", "no", "off"]);

/**
 * Consumer half of the email queue, split into its own module so it can be
 * switched off with QUEUE_WORKER_ENABLED=false (API-only replicas).
 */
@Module({
  providers: [EmailProcessor, EmailService],
})
class EmailWorkerModule {}

@Module({
  imports: [
    BullModule.registerQueue({ name: EMAIL_QUEUE }),
    MailerModule.forRootAsync({
      imports: [],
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
        !WORKER_DISABLED_VALUES.has(
          (env.QUEUE_WORKER_ENABLED ?? "true").toLowerCase()
        )
    ),
  ],
  providers: [EmailService, EmailQueue],
  exports: [EmailService, EmailQueue],
})
export class EmailModule {}
