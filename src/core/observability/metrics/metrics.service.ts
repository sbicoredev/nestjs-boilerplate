import { Injectable } from "@nestjs/common";
import {
  type Counter,
  type Histogram,
  type MetricOptions,
  metrics,
  type UpDownCounter,
} from "@opentelemetry/api";

export const METER_NAME = "app";

/**
 * Factory for application metrics, backed by the OpenTelemetry metrics API.
 * Whatever is created here is exported over OTLP and, when enabled, appears
 * on the Prometheus endpoint, with no extra wiring.
 *
 * Naming: lower-case dotted names with a domain prefix (`orders.created`),
 * units in `options.unit` ("s", "By", "{order}"): the Prometheus exporter
 * turns them into `orders_created_total`, `..._seconds`.
 *
 * Cardinality: attribute values must come from a small, fixed set (status,
 * method, route template, queue name). NEVER user ids, emails, raw URLs or
 * error messages: every distinct combination is a separate time series that
 * lives in the backend forever.
 *
 * Instruments are cached by name, so calling a factory twice is safe.
 */
@Injectable()
export class MetricsService {
  private readonly counters = new Map<string, Counter>();
  private readonly histograms = new Map<string, Histogram>();
  private readonly upDownCounters = new Map<string, UpDownCounter>();

  counter(name: string, options?: MetricOptions): Counter {
    let instrument = this.counters.get(name);
    if (!instrument) {
      instrument = metrics.getMeter(METER_NAME).createCounter(name, options);
      this.counters.set(name, instrument);
    }
    return instrument;
  }

  upDownCounter(name: string, options?: MetricOptions): UpDownCounter {
    let instrument = this.upDownCounters.get(name);
    if (!instrument) {
      instrument = metrics
        .getMeter(METER_NAME)
        .createUpDownCounter(name, options);
      this.upDownCounters.set(name, instrument);
    }
    return instrument;
  }

  histogram(name: string, options?: MetricOptions): Histogram {
    let instrument = this.histograms.get(name);
    if (!instrument) {
      instrument = metrics.getMeter(METER_NAME).createHistogram(name, options);
      this.histograms.set(name, instrument);
    }
    return instrument;
  }
}
