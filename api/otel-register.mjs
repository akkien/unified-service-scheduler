// OpenTelemetry ESM loader hook (ADR-0005): NestJS 12 is ESM-only, so instrumentations need this hook to patch it, even though
// `dist/` is CommonJS (README of @opentelemetry/instrumentation-nestjs-core). Loaded first: `node --import ./otel-register.mjs`.
import { register } from 'node:module';

register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);
