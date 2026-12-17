import { Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { DiscoveryService } from "@nestjs/core";
import { Repository } from "typeorm";

import { type TraceLayer, traceCall } from "./auto-trace.js";
import { NO_TRACE_METADATA } from "./no-trace.decorator.js";

/** Class names ending in "Service" that are infrastructure, not business logic. */
const EXCLUDED_SERVICES = new Set([
  "TracingService",
  "MetricsService",
  "CacheService", // per-request, hot; remove from this list if you want cache spans
  "ClsService",
  "DiscoveryService",
  "GracefulShutdownService",
]);

/** Library modules whose services must not be traced (hot, noisy, or not ours).
 *  Services from every other module are traced. Extend with
 *  OTEL_AUTO_TRACE_EXCLUDE_MODULES=ModuleA,ModuleB. */
const LIBRARY_MODULES = new Set([
  "BullModule",
  "BullRegistrarModule",
  "ClsModule",
  "ClsRootModule",
  "ConfigHostModule",
  "ConfigModule",
  "DiscoveryModule",
  "I18nModule",
  "JwtModule",
  "MailerCoreModule",
  "MailerModule",
  "TerminusModule",
  "ThrottlerModule",
  "TypeOrmCoreModule",
  "TypeOrmModule",
]);

const LIFECYCLE_HOOKS = new Set([
  "onModuleInit",
  "onApplicationBootstrap",
  "onModuleDestroy",
  "beforeApplicationShutdown",
  "onApplicationShutdown",
]);

/** TypeORM Repository methods that hit the database and return a promise.
 *  (createQueryBuilder & co. return builders synchronously, so they are left alone.) */
const REPOSITORY_METHODS = new Set([
  "find",
  "findBy",
  "findAndCount",
  "findAndCountBy",
  "findOne",
  "findOneBy",
  "findOneOrFail",
  "findOneByOrFail",
  "count",
  "countBy",
  "exists",
  "existsBy",
  "sum",
  "average",
  "minimum",
  "maximum",
  "save",
  "insert",
  "update",
  "upsert",
  "delete",
  "remove",
  "softDelete",
  "softRemove",
  "restore",
  "recover",
  "increment",
  "decrement",
  "query",
]);

const GeneratorFunction = Object.getPrototypeOf(function* () {}).constructor;
const AsyncGeneratorFunction = Object.getPrototypeOf(
  async function* () {}
).constructor;

type Fn = (...args: unknown[]) => unknown;

/**
 * Wraps service and repository methods in spans once the app is wired.
 * Controllers are handled by ControllerTraceInterceptor instead.
 *
 * OTEL_AUTO_TRACE_LAYERS (default "controller,service,repository", or "none")
 * chooses what is traced.
 */
@Injectable()
export class AutoTraceBootstrap implements OnModuleInit {
  private readonly logger = new Logger(AutoTraceBootstrap.name);
  private readonly patched = new WeakSet<object>();

  constructor(private readonly discovery: DiscoveryService) {}

  onModuleInit(): void {
    const layers = AutoTraceBootstrap.enabledLayers();
    if (!(layers.has("service") || layers.has("repository"))) {
      return;
    }
    const excludedModules = new Set([
      ...LIBRARY_MODULES,
      ...(process.env.OTEL_AUTO_TRACE_EXCLUDE_MODULES ?? "")
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean),
    ]);
    const traced: string[] = [];
    let providers = 0;
    let methods = 0;

    for (const wrapper of this.discovery.getProviders()) {
      const { instance } = wrapper;
      if (
        !instance ||
        typeof instance !== "object" ||
        wrapper.isTransient ||
        !wrapper.isDependencyTreeStatic() ||
        this.patched.has(instance)
      ) {
        continue;
      }

      let layer: TraceLayer | undefined;
      let label: string | undefined;
      let pick: (name: string) => boolean = () => false;

      if (layers.has("repository") && instance instanceof Repository) {
        layer = "repository";
        label = `${instance.metadata.name}Repository`;
        pick = (name) => REPOSITORY_METHODS.has(name);
      } else if (
        layers.has("service") &&
        !wrapper.inject && // factory providers are not our classes
        !excludedModules.has(wrapper.host?.name ?? "") &&
        instance.constructor.name.endsWith("Service") &&
        !EXCLUDED_SERVICES.has(instance.constructor.name) &&
        !Reflect.getMetadata(NO_TRACE_METADATA, instance.constructor)
      ) {
        layer = "service";
        label = instance.constructor.name;
        pick = (name) => !(LIFECYCLE_HOOKS.has(name) || name.startsWith("_"));
      }

      if (layer && label) {
        this.patched.add(instance);
        const count = this.patch(
          instance as Record<string, unknown>,
          label,
          layer,
          pick
        );
        if (count > 0) {
          providers += 1;
          methods += count;
          traced.push(label);
        }
      }
    }
    this.logger.log(
      `Auto-tracing ${methods} methods on ${providers} services/repositories: ${traced.join(", ")}`
    );
  }

  static enabledLayers(env = process.env): Set<TraceLayer> {
    const raw = (env.OTEL_AUTO_TRACE_LAYERS ?? "controller,service,repository")
      .split(",")
      .map((part) => part.trim());
    return new Set(
      raw.filter((part): part is TraceLayer =>
        ["controller", "service", "repository"].includes(part)
      )
    );
  }

  private patch(
    instance: Record<string, unknown>,
    label: string,
    layer: TraceLayer,
    pick: (name: string) => boolean
  ): number {
    const seen = new Set<string>();
    let count = 0;
    for (
      let proto = Object.getPrototypeOf(instance) as object | null;
      proto && proto !== Object.prototype;
      proto = Object.getPrototypeOf(proto) as object | null
    ) {
      for (const name of Object.getOwnPropertyNames(proto)) {
        if (name === "constructor" || seen.has(name)) {
          continue;
        }
        seen.add(name);
        const descriptor = Object.getOwnPropertyDescriptor(proto, name);
        const original = descriptor?.value as Fn | undefined;
        if (
          typeof original !== "function" ||
          !pick(name) ||
          original instanceof GeneratorFunction ||
          original instanceof AsyncGeneratorFunction ||
          Reflect.getMetadata(NO_TRACE_METADATA, original)
        ) {
          continue;
        }
        const spanName = `${label}.${name}`;
        const wrapped = function (this: unknown, ...args: unknown[]) {
          return traceCall(spanName, layer, () => original.apply(this, args));
        };
        Object.defineProperty(wrapped, "name", { value: name });
        // Keep decorator metadata (@Cron, @OnEvent, ...) reachable on the wrapper.
        for (const key of Reflect.getMetadataKeys(original)) {
          Reflect.defineMetadata(
            key,
            Reflect.getMetadata(key, original),
            wrapped
          );
        }
        instance[name] = wrapped;
        count += 1;
      }
    }
    return count;
  }
}
