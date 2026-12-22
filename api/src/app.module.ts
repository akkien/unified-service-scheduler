import { type DynamicModule, Module } from '@nestjs/common';
import { ConfigModule, type ConfigModuleOptions } from '@nestjs/config';
import { ClockModule } from './common/clock';
import { envSchema } from './common/config/env.schema';

export type AppModuleOptions = Pick<ConfigModuleOptions, 'ignoreEnvFile' | 'envFilePath'>;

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
        ClockModule,
      ],
    };
  }
}
