import "reflect-metadata";

import type { Job } from "bullmq";
import { describe, expect, it, vi } from "vitest";

import { EmailProcessor } from "./email.processor.js";
import type { SendEmailOptions } from "./email.service.js";

const data = { to: "a@b.c", template: "verify-email" } as SendEmailOptions;

describe("EmailProcessor", () => {
  function build() {
    const emailService = { send: vi.fn() };
    const cls = { run: (fn: () => unknown) => fn(), set: vi.fn() };
    const processor = new EmailProcessor(
      emailService as never,
      cls as never,
      {
        concurrency: 7,
      } as never
    );
    return { emailService, processor };
  }

  it("sends the job payload through EmailService", async () => {
    const { emailService, processor } = build();
    await processor.process({
      data,
      queueName: "email",
    } as Job<SendEmailOptions>);
    expect(emailService.send).toHaveBeenCalledWith(data);
  });

  it("lets a send failure propagate so BullMQ retries the job", async () => {
    const { emailService, processor } = build();
    emailService.send.mockRejectedValue(new Error("smtp down"));
    await expect(
      processor.process({ data, queueName: "email" } as Job<SendEmailOptions>)
    ).rejects.toThrow("smtp down");
  });

  it("applies QUEUE_CONCURRENCY to the worker once the app has booted", () => {
    const { processor } = build();
    const worker = { concurrency: 1 };
    Object.defineProperty(processor, "worker", { get: () => worker });
    processor.onApplicationBootstrap();
    expect(worker.concurrency).toBe(7);
  });

  it("logs failed attempts without throwing", () => {
    const { processor } = build();
    expect(() =>
      processor.onFailed(
        { id: "1", attemptsMade: 1, opts: { attempts: 5 } } as Job,
        new Error("x")
      )
    ).not.toThrow();
    expect(() => processor.onFailed(undefined, new Error("x"))).not.toThrow();
  });
});
