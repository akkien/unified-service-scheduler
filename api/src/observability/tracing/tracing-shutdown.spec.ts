import { registerTracingShutdown, TracingShutdown } from './tracing-shutdown';

describe('TracingShutdown (ADR-0005)', () => {
  afterEach(() => {
    registerTracingShutdown(undefined);
  });

  it('spec §7 on application shutdown it awaits the registered SDK shutdown (flushes buffered spans)', async () => {
    let flushed = false;
    registerTracingShutdown(async () => {
      await Promise.resolve();
      flushed = true;
    });

    await new TracingShutdown().onApplicationShutdown();

    expect(flushed).toBe(true);
  });

  it('spec §7 without a registered SDK (tests, `yarn start:dev`, tracing disabled) it does nothing', async () => {
    await expect(new TracingShutdown().onApplicationShutdown()).resolves.toBeUndefined();
  });

  it('spec §7 an SDK shutdown failure does not fail the application shutdown', async () => {
    registerTracingShutdown(() => Promise.reject(new Error('exporter down')));

    await expect(new TracingShutdown().onApplicationShutdown()).resolves.toBeUndefined();
  });
});
