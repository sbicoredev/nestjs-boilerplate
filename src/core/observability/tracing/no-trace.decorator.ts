import "reflect-metadata";

export const NO_TRACE_METADATA = Symbol("observability:no-trace");

/**
 * Opt a class or a single method out of automatic layer tracing
 * (controllers, services, repositories). Use it on hot, tiny or noisy code.
 */
export function NoTrace(): ClassDecorator & MethodDecorator {
  return (
    target: object,
    _propertyKey?: string | symbol,
    descriptor?: PropertyDescriptor
  ) => {
    Reflect.defineMetadata(
      NO_TRACE_METADATA,
      true,
      descriptor?.value ?? target
    );
  };
}
