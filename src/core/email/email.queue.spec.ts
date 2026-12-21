import "reflect-metadata";

import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EMAIL_JOB_OPTIONS, SEND_EMAIL_JOB } from "./email.constants.js";
import { EmailQueue } from "./email.queue.js";
import type { SendEmailOptions } from "./email.service.js";

const email: SendEmailOptions = {
  to: "ada@example.com",
  subject: "Verify",
  template: "verify-email",
  context: {
    name: "Ada",
    appName: "App",
    actionUrl: "https://x/y",
    expiresIn: "1 hour",
  },
};

describe("EmailQueue", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("adds a send job with retry/backoff/retention options", async () => {
    const add = vi.fn().mockResolvedValue({ id: "1" });
    const queue = new EmailQueue({ add } as never);

    await expect(queue.enqueue(email)).resolves.toBe(true);

    expect(add).toHaveBeenCalledWith(SEND_EMAIL_JOB, email, EMAIL_JOB_OPTIONS);
    expect(EMAIL_JOB_OPTIONS.attempts).toBeGreaterThan(1);
    expect(EMAIL_JOB_OPTIONS.backoff.type).toBe("exponential");
    expect(EMAIL_JOB_OPTIONS.removeOnComplete.count).toBeGreaterThan(0);
    expect(EMAIL_JOB_OPTIONS.removeOnFail.count).toBeGreaterThan(0);
  });

  it("is fail-open: returns false (and doesn't throw) when Redis rejects", async () => {
    const queue = new EmailQueue({
      add: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
    } as never);
    await expect(queue.enqueue(email)).resolves.toBe(false);
  });

  it("gives up after a timeout instead of hanging the request", async () => {
    const queue = new EmailQueue({
      add: vi.fn(() => new Promise(() => undefined)),
    } as never);

    const result = queue.enqueue(email);
    await vi.advanceTimersByTimeAsync(3500);

    await expect(result).resolves.toBe(false);
  });

  describe("counts", () => {
    it("reads the waiting, active, delayed and failed job counts", async () => {
      const getJobCounts = vi
        .fn()
        .mockResolvedValue({ waiting: 4, active: 1, delayed: 2, failed: 9 });
      const queue = new EmailQueue({ getJobCounts } as never);

      await expect(queue.counts(5000)).resolves.toEqual({
        waiting: 4,
        active: 1,
        delayed: 2,
        failed: 9,
      });
      expect(getJobCounts).toHaveBeenCalledWith(
        "waiting",
        "active",
        "delayed",
        "failed"
      );
    });

    it("treats a state BullMQ leaves out as zero", async () => {
      const queue = new EmailQueue({
        getJobCounts: vi.fn().mockResolvedValue({ waiting: 2 }),
      } as never);

      await expect(queue.counts(5000)).resolves.toEqual({
        waiting: 2,
        active: 0,
        delayed: 0,
        failed: 0,
      });
    });

    it("rejects, rather than hanging, when Redis never answers", async () => {
      const queue = new EmailQueue({
        getJobCounts: vi.fn().mockReturnValue(new Promise(() => undefined)),
      } as never);

      const result = expect(queue.counts(1500)).rejects.toThrow(
        "timed out after 1500ms"
      );
      await vi.advanceTimersByTimeAsync(1500);
      await result;
    });
  });
});
