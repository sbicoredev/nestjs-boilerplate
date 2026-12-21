import type { Server } from "node:http";

import { getQueueToken } from "@nestjs/bullmq";
import type { INestApplication } from "@nestjs/common";
import { MailerService } from "@nestjs-modules/mailer";
import type { Queue } from "bullmq";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { EMAIL_QUEUE } from "../src/core/email/email.constants.js";
import { EmailQueue } from "../src/core/email/email.queue.js";
import {
  purgeTestUsers,
  registerAndLogin,
  registerUser,
} from "./utils/auth-helpers.js";
import { createTestApp } from "./utils/bootstrap-app.js";

// The worker is a conditionally registered module whose switch is read while
// the module graph is built, so the variable must be set before AppModule is
// imported. vi.hoisted() runs ahead of the (hoisted) imports above.
const previousWorkerSetting = vi.hoisted(() => {
  const previous = process.env.QUEUE_WORKER_ENABLED;
  process.env.QUEUE_WORKER_ENABLED = "true";
  return previous;
});

/**
 * The whole email path for real: HTTP request -> EmailQueue (BullMQ producer,
 * Redis) -> EmailProcessor (BullMQ worker, in this process) -> EmailService ->
 * MailerService. Only the final SMTP hop is faked.
 */
describe("Email queue (e2e, real BullMQ + Redis)", () => {
  let app: INestApplication<Server>;
  const sendMail = vi.fn();

  beforeAll(async () => {
    app = await createTestApp(
      (builder) =>
        builder.overrideProvider(MailerService).useValue({ sendMail }),
      { fakeEmailQueue: false }
    );
    // start from an empty queue: earlier runs may have left jobs behind
    await app
      .get<Queue>(getQueueToken(EMAIL_QUEUE))
      .obliterate({ force: true });
  });

  afterAll(async () => {
    await purgeTestUsers(app);
    await app.close();
    if (previousWorkerSetting === undefined) {
      delete process.env.QUEUE_WORKER_ENABLED;
    } else {
      process.env.QUEUE_WORKER_ENABLED = previousWorkerSetting;
    }
  });

  it("uses the real producer, not a fake", () => {
    expect(app.get(EmailQueue)).toBeInstanceOf(EmailQueue);
  });

  it("reports the real queue's job counts on /health", async () => {
    const res = await request(app.getHttpServer()).get("/health").expect(200);

    expect(res.body.checks["queue-email"]).toEqual({
      status: "up",
      waiting: expect.any(Number),
      active: expect.any(Number),
      delayed: expect.any(Number),
      failed: expect.any(Number),
    });
  });

  it("counts() sees a job that is waiting in Redis", async () => {
    // a queue nobody consumes, so the job stays put long enough to count it
    const queue = app.get<Queue>(getQueueToken(EMAIL_QUEUE));
    await queue.pause();
    try {
      const before = await app.get(EmailQueue).counts(5000);
      await queue.add("probe-job", {});
      const after = await app.get(EmailQueue).counts(5000);

      expect(after.waiting).toBe(before.waiting + 1);
    } finally {
      await queue.obliterate({ force: true });
      await queue.resume();
    }
  });

  it("registering a user results in a verification email being handed to the mailer", async () => {
    const { email } = await registerUser(app, { name: "Queued Quentin" });

    await vi.waitFor(
      () =>
        expect(sendMail).toHaveBeenCalledWith(
          expect.objectContaining({
            to: email,
            template: "verify-email",
            context: expect.objectContaining({
              name: "Queued Quentin",
              actionUrl: expect.stringContaining(
                "http://localhost:3000/verify-email?token="
              ),
            }),
          })
        ),
      { timeout: 10_000 }
    );
  });

  it("retries a failed send with backoff until it succeeds", async () => {
    const user = await registerAndLogin(app);
    await vi.waitFor(
      () =>
        expect(sendMail).toHaveBeenCalledWith(
          expect.objectContaining({ to: user.email })
        ),
      { timeout: 10_000 }
    );
    sendMail.mockClear();
    sendMail.mockRejectedValueOnce(new Error("SMTP server unavailable"));

    await request(app.getHttpServer())
      .post("/api/auth/forgot-password")
      .send({ email: user.email })
      .expect(202);

    // first attempt fails immediately, the retry follows after the 5 s backoff
    await vi.waitFor(
      () => {
        const resetMails = sendMail.mock.calls.filter(
          ([message]) => message.template === "reset-password"
        );
        expect(resetMails).toHaveLength(2);
      },
      { timeout: 20_000, interval: 250 }
    );
  }, 30_000);
});
