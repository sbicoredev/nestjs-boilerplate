import path from "node:path";

import { Module } from "@nestjs/common";
import type { ConfigType } from "@nestjs/config";
import {
  AcceptLanguageResolver,
  HeaderResolver,
  I18nModule,
  QueryResolver,
} from "nestjs-i18n";

import { appConfig } from "~/configs/app.config.js";

@Module({
  imports: [
    I18nModule.forRootAsync({
      resolvers: [
        { use: QueryResolver, options: ["lang"] },
        AcceptLanguageResolver,
        new HeaderResolver(["x-lang"]),
      ],
      imports: [],
      inject: [appConfig.KEY],
      useFactory: (appConfigs: ConfigType<typeof appConfig>) => {
        // Type generation writes into `src/` and the watcher re-reads the
        // JSON files; both only make sense on a developer's machine. In a
        // container `src/` does not exist (ENOENT on every boot).
        const isDevelopment = appConfigs.environment === "development";
        return {
          fallbackLanguage: appConfigs.fallbackLanguage,
          loaderOptions: {
            path: path.join(import.meta.dirname, "/i18n/"),
            watch: isDevelopment,
          },
          typesOutputPath: isDevelopment
            ? path.join(
                import.meta.dirname,
                "../../../src/generated/i18n.generated.ts"
              )
            : undefined,
          logging: isDevelopment,
        };
      },
    }),
  ],
})
export class InternationalizationModule {}
