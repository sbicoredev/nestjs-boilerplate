import { context, ROOT_CONTEXT } from "@opentelemetry/api";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CORRELATION_ID_KEY } from "../observability/context/correlation-id.propagator.js";
import { runInJobContext } from "./job-context.js";

afterEach(() => vi.restoreAllMocks());

function fakeCls() {
  const store = new Map<string, unknown>();
  return {
    store,
    cls: {
      run: (fn: () => unknown) => fn(),
      set: (k: string, v: unknown) => store.set(k, v),
    },
  };
}

describe("runInJobContext", () => {
  it("restores the producer's correlation id and sets the job id", async () => {
    vi.spyOn(context, "active").mockReturnValue(
      ROOT_CONTEXT.setValue(CORRELATION_ID_KEY, "flow-12345678")
    );
    const { cls, store } = fakeCls();
    const result = await runInJobContext(
      cls as never,
      { id: "7", queueName: "email" },
      async () => "ok"
    );
    expect(result).toBe("ok");
    expect(store.get("observability.correlationId")).toBe("flow-12345678");
    expect(store.get("observability.jobId")).toBe("email:7");
  });

  it("starts a new transaction for jobs without a producer context", async () => {
    const { cls, store } = fakeCls();
    await runInJobContext(
      cls as never,
      { id: "9", queueName: "email" },
      async () => undefined
    );
    expect(store.get("observability.correlationId")).toBe("job-email:9");
  });

  it("propagates handler failures so BullMQ can retry", async () => {
    const { cls } = fakeCls();
    await expect(
      runInJobContext(cls as never, { queueName: "q" }, () =>
        Promise.reject(new Error("x"))
      )
    ).rejects.toThrow("x");
  });
});
