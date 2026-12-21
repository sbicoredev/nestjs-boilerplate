import type { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { apiReference } from "@scalar/nestjs-api-reference";

interface OpenApiOptions {
  path: string;
  title: string;
  version: string;
}

export function setupOpenApi(app: INestApplication, options: OpenApiOptions) {
  const config = new DocumentBuilder()
    .setTitle(options.title)
    .setDescription("API documentation")
    .setVersion(options.version)
    .addBearerAuth(
      { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      "accessToken"
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);

  app.use(
    options.path,
    apiReference({
      sources: [{ content: document, title: options.title }],
    })
  );
}
