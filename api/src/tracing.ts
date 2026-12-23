/**
 * OpenTelemetry bootstrap (ADR-0005, spec §7 Observability). Preloaded before the app, after the ESM loader hook:
 * `node --import ./otel-register.mjs --require ./dist/tracing.js dist/main`. NestJS 12 is ESM-only, so the hook in
 * `otel-register.mjs` is what lets the Nest (and other) instrumentations patch modules loaded through `require(esm)`.
 *
 * Configured from `OTEL_*` variables read by the SDK itself (`.env.example`): `OTEL_SDK_DISABLED=true` starts nothing,
 * `OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_ENDPOINT` (OTLP/HTTP, e.g. Jaeger on :4318). Runs before Nest and the Zod env check,
 * so it never reads `.env`: Compose passes the variables, and `yarn start:dev` runs without tracing.
 */
import { IncomingMessage } from 'node:http';
import { ExpressInstrumentation } from '@opentelemetry/instrumentation-express';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { NestInstrumentation } from '@opentelemetry/instrumentation-nestjs-core';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { PrismaInstrumentation } from '@prisma/instrumentation';
import { rememberServerSpan } from './observability/tracing/server-span';
import { registerTracingShutdown } from './observability/tracing/tracing-shutdown';
import { isUntracedRequest } from './observability/tracing/untraced-requests';

// Traces only: metrics are Prometheus (`/metrics`) and logs are pino JSON on stdout (ADR-0005).
process.env.OTEL_METRICS_EXPORTER ??= 'none';
process.env.OTEL_LOGS_EXPORTER ??= 'none';

const sdk = new NodeSDK({
  instrumentations: [
    new HttpInstrumentation({
      ignoreIncomingRequestHook: isUntracedRequest,
      // Keep the server span per request: inside `app.use` middleware the active span is an Express layer span.
      requestHook: (span, request) => {
        if (request instanceof IncomingMessage) rememberServerSpan(request, span);
      },
    }),
    new ExpressInstrumentation(),
    new NestInstrumentation(),
    new PgInstrumentation(),
    new PrismaInstrumentation(),
  ],
});
sdk.start();
// Flushed by Nest's shutdown hook (`TracingShutdown`), after the HTTP server closed; no signal listener of our own here.
registerTracingShutdown(() => sdk.shutdown());
