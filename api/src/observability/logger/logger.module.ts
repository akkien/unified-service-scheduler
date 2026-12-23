import type { IncomingMessage, ServerResponse } from 'node:http';
import { type DynamicModule, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LoggerModule, type Params } from 'nestjs-pino';
import type { DestinationStream, LevelWithSilent } from 'pino';
import { REQUEST_ID_HEADER, resolveRequestId } from '../../common/correlation';
import type { Env } from '../../common/config/env.schema';
import { traceLogFields } from '../tracing/trace-context';

/** Sets `req.id` once per request; logger, response header and problem+json body all read it (spec AC-23). */
export function assignRequestId(req: IncomingMessage, res: ServerResponse): string {
  const id = resolveRequestId(req.headers[REQUEST_ID_HEADER.toLowerCase()]);
  res.setHeader(REQUEST_ID_HEADER, id);
  return id;
}

const HEALTH_PATH = /^\/health\//;

/**
 * Level of the automatic "request completed" line, decided when the response finishes. Successful `/health/*`
 * probes (Docker / orchestrator, every few seconds) are silenced; a failing probe is still logged.
 */
export function requestLogLevel(
  req: Pick<IncomingMessage, 'url'>,
  res: Pick<ServerResponse, 'statusCode'>,
): LevelWithSilent {
  const isHealthCheck = HEALTH_PATH.test(req.url ?? '');
  return isHealthCheck && res.statusCode < 400 ? 'silent' : 'info';
}

/**
 * pino JSON logs to stdout (ADR-0005). Every request line carries `requestId`, and `traceId` / `spanId` when tracing is on (AC-23);
 * request / response serializers keep method, url and status only — no headers or bodies (no PII).
 */
@Module({})
export class AppLoggerModule {
  static forRoot(destination?: DestinationStream): DynamicModule {
    return {
      module: AppLoggerModule,
      imports: [
        LoggerModule.forRootAsync({
          inject: [ConfigService],
          useFactory: (config: ConfigService<Env, true>): Params => ({
            pinoHttp: {
              level: config.get('LOG_LEVEL', { infer: true }),
              stream: destination,
              // Read when each line is written, so it is the span active at that moment; `{}` with tracing off.
              mixin: () => traceLogFields(),
              genReqId: assignRequestId,
              customLogLevel: requestLogLevel,
              quietReqLogger: true,
              customAttributeKeys: { reqId: 'requestId' },
              serializers: {
                req: (req: { method?: string; url?: string }) => ({
                  method: req.method,
                  url: req.url,
                }),
                res: (res: { statusCode?: number }) => ({ statusCode: res.statusCode }),
              },
            },
          }),
        }),
      ],
    };
  }
}
