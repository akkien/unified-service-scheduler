import { type DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { ConfigModule, type ConfigModuleOptions } from '@nestjs/config';
import type { DestinationStream } from 'pino';
import { ClockModule } from './common/clock';
import { envSchema } from './common/config/env.schema';
import { ProblemDetailsFilter } from './common/filters/problem-details.filter';
import { createValidationPipe } from './common/validation/validation.pipe';
import { AvailabilityModule } from './modules/availability/availability.module';
import { AppointmentsModule } from './modules/appointments/appointments.module';
import { HealthModule } from './modules/health/health.module';
import { ReferenceDataModule } from './modules/reference-data/reference-data.module';
import { AppLoggerModule } from './observability/logger/logger.module';
import { MetricsModule } from './observability/metrics/metrics.module';
import { TracingShutdown } from './observability/tracing/tracing-shutdown';
import { PrismaModule } from './prisma/prisma.module';

export type AppModuleOptions = Pick<ConfigModuleOptions, 'ignoreEnvFile' | 'envFilePath'> & {
  /** Log destination; defaults to stdout. Tests pass an in-memory stream. */
  logDestination?: DestinationStream;
};

/**
 * Root module. Built with `forRoot()` so config validation runs when the app is bootstrapped,
 * not when this file is imported, and tests can control the environment.
 */
@Module({})
export class AppModule {
  static forRoot(options: AppModuleOptions = {}): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          cache: true,
          validationSchema: envSchema,
          envFilePath: options.envFilePath ?? ['.env', '../.env'],
          ignoreEnvFile: options.ignoreEnvFile ?? false,
        }),
        AppLoggerModule.forRoot(options.logDestination),
        MetricsModule,
        ClockModule,
        PrismaModule,
        HealthModule,
        ReferenceDataModule,
        AppointmentsModule,
        AvailabilityModule,
      ],
      providers: [
        { provide: APP_PIPE, useFactory: createValidationPipe },
        { provide: APP_FILTER, useClass: ProblemDetailsFilter },
        TracingShutdown,
      ],
    };
  }
}
