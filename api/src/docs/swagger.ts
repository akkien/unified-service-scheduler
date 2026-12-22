import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/** OpenAPI generated from the code (ADR-0004): Swagger UI at `/docs`, JSON at `/docs-json`; not versioned (spec FR-10). */
export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('Unified Service Scheduler API')
    .setDescription(
      'Books dealership service appointments only when a service bay and a qualified technician are free for the whole ' +
        'service duration. Errors are RFC 9457 `application/problem+json` with a stable `code`.',
    )
    .setVersion('1.0')
    .build();
  SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, config));
}
