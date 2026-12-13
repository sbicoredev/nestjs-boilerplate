import type { Server } from "node:http";

import type { INestApplication, Type } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test, type TestingModuleBuilder } from "@nestjs/testing";

import { AppModule } from "../../src/app.module.js";
import { configureApp } from "../../src/app.setup.js";
import { EmailQueue } from "../../src/core/email/email.queue.js";
import { FakeEmailQueue } from "./fake-email-queue.js";

export interface CreateTestAppOptions {
  /**
   * Replace `EmailQueue` with a capturing fake (default). Pass `false` to
   * exercise the real BullMQ producer, e.g. in the queue integration test.
   */
  fakeEmailQueue?: boolean;
  /** Extra controllers, e.g. a probe controller that only exists in a test. */
  controllers?: Type<unknown>[];
}

/**
 * Boots the real application for e2e tests, against the Postgres / Redis that
 * `.env.test.local` points at.
 *
 * Everything that makes the HTTP surface what it is (proxy trust, route
 * prefix, versioning, CORS, helmet, compression, graceful shutdown) comes
 * from `configureApp()` in src/app.setup.ts, the same function main.ts calls,
 * so tests cannot drift from production. The only difference is that the
 * server listens on an ephemeral port.
 *
 * @param customize optional hook to call `.overrideProvider(...)` on the
 *   TestingModuleBuilder before it is compiled.
 */
export async function createTestApp(
  customize: (builder: TestingModuleBuilder) => TestingModuleBuilder = (
    builder
  ) => builder,
  options: CreateTestAppOptions = {}
): Promise<INestApplication<Server>> {
  const { fakeEmailQueue = true, controllers = [] } = options;

  let builder = Test.createTestingModule({
    imports: [AppModule],
    controllers,
  });
  if (fakeEmailQueue) {
    builder = builder
      .overrideProvider(EmailQueue)
      .useValue(new FakeEmailQueue());
  }
  const moduleFixture = await customize(builder).compile();

  const app = moduleFixture.createNestApplication<NestExpressApplication>();
  configureApp(app);
  await app.init();
  await app.listen(0);

  return app as unknown as INestApplication<Server>;
}

/** The capturing fake installed by `createTestApp()` (unless disabled). */
export function getEmailQueue(app: INestApplication<Server>): FakeEmailQueue {
  const queue = app.get(EmailQueue) as unknown;
  if (!(queue instanceof FakeEmailQueue)) {
    throw new TypeError(
      "EmailQueue is not the fake; was createTestApp({ fakeEmailQueue: false }) used?"
    );
  }
  return queue;
}
