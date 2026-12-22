import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import type { Env } from './common/config/env.schema';
import { configureApp } from './configure-app';
import { setupSwagger } from './docs/swagger';

async function bootstrap(): Promise<void> {
  // bufferLogs: hold startup logs until the pino logger is attached (nestjs-pino docs); Nest types its options as a class.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
  const app = await NestFactory.create(AppModule.forRoot(), { bufferLogs: true });
  configureApp(app);
  setupSwagger(app);
  app.enableShutdownHooks();

  const config = app.get<ConfigService<Env, true>>(ConfigService);
  await app.listen(config.get('PORT', { infer: true }));
}

void bootstrap();
