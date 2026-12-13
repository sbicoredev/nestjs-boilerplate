import { CACHE_MANAGER, CacheInterceptor } from "@nestjs/cache-manager";
import { ExecutionContext, Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Reflector } from "@nestjs/core";

import {
  HTTP_CACHE_METADATA,
  type HttpCacheMetadata,
} from "~/common/decorators/http-cache.decorator.js";
import type { Configurations } from "~/common/types.js";

type CacheableRequest = {
  method?: string;
  originalUrl?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  user?: { id?: string };
};

/**
 * Opt-in whole-response HTTP cache. Only handlers/controllers decorated
 * with `@HttpCache()` are cached; everything else passes straight through.
 *
 * The cache key is `<app prefix>:http:<method>:<url>:<user id | anon>`
 * (plus any `varyHeaders`), so responses are namespaced to this app and
 * never shared between users. The underlying CacheInterceptor is already
 * fail-open: a cache error falls through to the real handler.
 *
 * Registered as a global APP_INTERCEPTOR in app.module.ts, *before*
 * ClassSerializerInterceptor, so cached bodies are already serialised.
 */
@Injectable()
export class HttpCacheInterceptor extends CacheInterceptor {
  constructor(
    @Inject(CACHE_MANAGER) cacheManager: unknown,
    @Inject(Reflector) reflector: Reflector,
    private readonly configService: ConfigService<Configurations>
  ) {
    super(cacheManager, reflector);
  }

  protected override trackBy(context: ExecutionContext): string | undefined {
    const metadata = this.readMetadata(context);
    if (!metadata) {
      return;
    }

    const request = context.switchToHttp().getRequest<CacheableRequest>();
    if (request.method !== "GET") {
      return;
    }

    const prefix = this.configService.get("app.prefix", { infer: true });
    const url = request.originalUrl ?? request.url ?? "";
    const userId = request.user?.id ?? "anon";
    const vary = (metadata.varyHeaders ?? [])
      .map((name) => `${name}=${String(request.headers?.[name] ?? "")}`)
      .join("&");

    return `${prefix}:http:GET:${url}:${userId}${vary ? `:${vary}` : ""}`;
  }

  /** @HttpCache() on the handler wins over one on the controller class. */
  private readMetadata(
    context: ExecutionContext
  ): HttpCacheMetadata | undefined {
    return (
      this.reflector.get<HttpCacheMetadata | undefined>(
        HTTP_CACHE_METADATA,
        context.getHandler()
      ) ??
      this.reflector.get<HttpCacheMetadata | undefined>(
        HTTP_CACHE_METADATA,
        context.getClass()
      )
    );
  }
}
