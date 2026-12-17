import {
  Global,
  type MiddlewareConsumer,
  Module,
  type NestModule,
  RequestMethod,
} from "@nestjs/common";
import { APP_INTERCEPTOR, DiscoveryModule } from "@nestjs/core";

import { AutoTraceBootstrap } from "./auto-trace.bootstrap.js";
import { ControllerTraceInterceptor } from "./controller-trace.interceptor.js";
import { TraceContextMiddleware } from "./trace-context.middleware.js";
import { TracingService } from "./tracing.service.js";

const controllerTracing = AutoTraceBootstrap.enabledLayers().has("controller")
  ? [{ provide: APP_INTERCEPTOR, useClass: ControllerTraceInterceptor }]
  : [];

@Global()
@Module({
  imports: [DiscoveryModule],
  providers: [TracingService, AutoTraceBootstrap, ...controllerTracing],
  exports: [TracingService],
})
export class TracingModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(TraceContextMiddleware)
      .forRoutes({ path: "{/*splat}", method: RequestMethod.ALL });
  }
}
