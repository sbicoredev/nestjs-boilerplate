import {
  ClassSerializerInterceptor,
  Module,
  ValidationPipe,
} from "@nestjs/common";
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from "@nestjs/core";

import { AppController } from "./app.controller.js";
import { AppService } from "./app.service.js";
import { ValidationException } from "./common/error/validation.exception.js";
import { HttpCacheInterceptor } from "./core/cache/http-cache.interceptor.js";
import { CoreModule } from "./core/core.module.js";
import { GlobalExceptionFilter } from "./core/filters/global-exception.filter.js";
import { AuthModule } from "./modules/auth/auth.module.js";
import { HealthModule } from "./modules/health/health.module.js";
import { TodoModule } from "./modules/todo/todo.module.js";
import { UsersModule } from "./modules/users/users.module.js";

@Module({
  imports: [CoreModule, HealthModule, UsersModule, AuthModule, TodoModule],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_PIPE,
      useFactory: () =>
        new ValidationPipe({
          exceptionFactory: (errors) => new ValidationException(errors),
          whitelist: true,
          transform: true,
          forbidUnknownValues: false,
          validateCustomDecorators: true,
          forbidNonWhitelisted: true,
        }),
    },
    // Interceptor order is significant: the first one registered is the
    // outermost. The HTTP cache must wrap the serializer, so what it stores
    // (and replays on a hit, without running the handler or anything inside
    // it) is the already-serialised body. With the order reversed a cached
    // plain object would be replayed *unserialised*, leaking every
    // @Exclude()d field. Both are registered here, side by side, rather than
    // in separate modules, so the order cannot change by accident
    // (test/http-cache.e2e-spec.ts guards it).
    { provide: APP_INTERCEPTOR, useClass: HttpCacheInterceptor },
    // Applies class-transformer decorators (@Exclude/@Expose) on responses.
    { provide: APP_INTERCEPTOR, useClass: ClassSerializerInterceptor },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
  ],
})
export class AppModule {}
