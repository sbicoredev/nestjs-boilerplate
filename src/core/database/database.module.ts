import { Module } from "@nestjs/common";
import { TypeOrmModule, type TypeOrmModuleOptions } from "@nestjs/typeorm";

import type { Configurations } from "~/common/types.js";
import { appConfig } from "~/configs/app.config.js";
import { databaseConfig } from "~/configs/database.config.js";

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [databaseConfig.KEY, appConfig.KEY],
      useFactory: async (
        databaseConfigs: Configurations["database"],
        appConfigs: Configurations["app"]
      ) =>
        ({
          type: databaseConfigs.type,
          url: databaseConfigs.url,
          connectTimeoutMS: databaseConfigs.connectTimeout * 1000,
          poolSize: databaseConfigs.maxConnections,
          ssl: databaseConfigs.enableSSL
            ? {
                rejectUnauthorized: databaseConfigs.sslRejectUnauthorized,
              }
            : false,
          autoLoadEntities: true,
          synchronize:
            appConfigs.environment !== "production" && databaseConfigs.sync,
          // Never "query": TypeORM prints the bound parameters, which here
          // include password and refresh-token hashes (same rule as
          // data-source.ts).
          logging:
            appConfigs.environment === "development"
              ? ["error", "warn", "migration"]
              : false,
          // Migrations are applied explicitly (`pnpm run migration:run`,
          // or `migration:run:prod` against the compiled output), never
          // automatically at app boot: running them from every replica's
          // startup would race. The running app therefore registers none.
          migrationsRun: false,
        }) satisfies TypeOrmModuleOptions,
    }),
  ],
})
export class DatabaseModule {}
