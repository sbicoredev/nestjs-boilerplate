import { type DynamicModule, Global, Module } from "@nestjs/common";
import { ClsModule } from "nestjs-cls";

import type { NestRequest, NestResponse } from "~/common/types.js";

import { resolveRequestIds } from "../observability/context/request-ids.js";
import {
  CLS_CORRELATION_ID,
  X_CORRELATION_ID,
  X_REQUEST_ID,
} from "../observability/observability.constants.js";
import { HttpContext } from "./http-context.js";

@Global() // Make the providers available application-wide without needing to import the module everywhere
@Module({})
export class HttpContextModule {
  static forRoot(): DynamicModule {
    return {
      module: HttpContextModule,
      imports: [
        ClsModule.forRoot({
          global: true,
          middleware: {
            mount: true,
            generateId: true,
            // A safe caller-supplied x-request-id is kept, anything else is
            // replaced by a UUIDv7 (see core/observability/context).
            idGenerator: (req: NestRequest) => resolveRequestIds(req).requestId,
            setup: (cls, req: NestRequest, res: NestResponse) => {
              const { requestId, correlationId } = resolveRequestIds(req);
              cls.set(CLS_CORRELATION_ID, correlationId);
              // Echo both ids so a client (or a gateway log) can quote them.
              res.setHeader(X_REQUEST_ID, requestId);
              res.setHeader(X_CORRELATION_ID, correlationId);
            },
          },
        }),
      ],
      providers: [HttpContext],
      exports: [HttpContext],
    };
  }
}
