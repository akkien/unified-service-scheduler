import { Injectable, type OnApplicationShutdown } from '@nestjs/common';

type Shutdown = () => Promise<void>;

/** Set by `tracing.ts` once the SDK started; undefined in tests, `yarn start:dev` and with tracing disabled. */
let sdkShutdown: Shutdown | undefined;

export function registerTracingShutdown(shutdown: Shutdown | undefined): void {
  sdkShutdown = shutdown;
}

/**
 * Flushes buffered spans when Nest shuts down (ADR-0005). Nest runs this hook after the HTTP server closed, so every request span has
 * ended, and only for signals after `enableShutdownHooks()` (main.ts): a SIGTERM before it (during `NestFactory.create`) keeps Node's
 * default exit. Best effort: a failing export never fails the shutdown, but it is not time-bounded (the exporter's own timeout, ≈ 10 s
 * without Jaeger), which is why Compose runs with tracing off unless Jaeger is started too (`.env.example`).
 */
@Injectable()
export class TracingShutdown implements OnApplicationShutdown {
  async onApplicationShutdown(): Promise<void> {
    await sdkShutdown?.().catch(() => undefined);
  }
}
