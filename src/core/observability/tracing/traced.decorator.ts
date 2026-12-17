import type { Attributes } from "@opentelemetry/api";

import { runInSpan } from "./tracing.service.js";

/**
 * Wraps an async-or-sync method in a span named `Class.method` (or `name`).
 * Works on any class, injectable or not, because it needs no DI.
 *
 * ```ts
 * @Traced()                       // span "InvoiceService.render"
 * async render(id: string) { ... }
 * ```
 *
 * The wrapped method always returns a Promise (spans end asynchronously).
 */
export function Traced(
  name?: string,
  attributes?: Attributes
): MethodDecorator {
  return (target, propertyKey, descriptor) => {
    const original = descriptor.value as unknown as (
      ...args: unknown[]
    ) => unknown;
    const spanName =
      name ?? `${target.constructor.name}.${String(propertyKey)}`;

    descriptor.value = function traced(this: unknown, ...args: unknown[]) {
      return runInSpan(spanName, () => original.apply(this, args), {
        attributes,
      });
    } as unknown as typeof descriptor.value;

    // Keep Nest's route/guard/pipe metadata (set by other decorators).
    for (const key of Reflect.getMetadataKeys(original)) {
      Reflect.defineMetadata(
        key,
        Reflect.getMetadata(key, original),
        descriptor.value as object
      );
    }
    return descriptor;
  };
}
