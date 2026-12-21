import { metrics } from "@opentelemetry/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { METER_NAME, MetricsService } from "./metrics.service.js";

describe("MetricsService", () => {
  const meter = {
    createCounter: vi.fn(),
    createUpDownCounter: vi.fn(),
    createHistogram: vi.fn(),
  };
  let getMeter: ReturnType<typeof vi.spyOn>;
  let service: MetricsService;

  beforeEach(() => {
    let created = 0;
    const nextInstrument = () => {
      created += 1;
      return { instrument: created };
    };
    for (const create of Object.values(meter)) {
      create.mockReset();
      create.mockImplementation(nextInstrument);
    }
    getMeter = vi.spyOn(metrics, "getMeter").mockReturnValue(meter as never);
    service = new MetricsService();
  });

  afterEach(() => {
    getMeter.mockRestore();
  });

  it.each([
    ["counter", "createCounter"],
    ["upDownCounter", "createUpDownCounter"],
    ["histogram", "createHistogram"],
  ] as const)(
    "%s() creates the instrument on the app meter, with the given options",
    (factory, create) => {
      const options = { unit: "s", description: "how long" };

      const instrument = service[factory]("orders.duration", options);

      expect(getMeter).toHaveBeenCalledWith(METER_NAME);
      expect(meter[create]).toHaveBeenCalledWith("orders.duration", options);
      expect(instrument).toBe(meter[create].mock.results[0]?.value);
    }
  );

  it.each(["counter", "upDownCounter", "histogram"] as const)(
    "%s() returns the cached instrument for a repeated name",
    (factory) => {
      const first = service[factory]("orders.created");
      const second = service[factory]("orders.created");

      expect(second).toBe(first);
      const created = Object.values(meter).reduce(
        (total, create) => total + create.mock.calls.length,
        0
      );
      expect(created).toBe(1);
    }
  );

  it("gives different names different instruments", () => {
    expect(service.counter("a")).not.toBe(service.counter("b"));
  });

  it("keeps the three kinds apart even when they share a name", () => {
    const counter = service.counter("orders");
    const upDown = service.upDownCounter("orders");
    const histogram = service.histogram("orders");

    expect(new Set([counter, upDown, histogram]).size).toBe(3);
  });
});
