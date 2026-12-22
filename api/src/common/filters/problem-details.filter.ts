import { type IncomingMessage, type ServerResponse, STATUS_CODES } from 'node:http';
import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { resolveRequestId, REQUEST_ID_HEADER } from '../correlation';
import {
  DomainError,
  ERROR_CODES,
  type ErrorCode,
  type ProblemDetails,
  ValidationFailedError,
} from '../errors';
import { recordProblemCode } from './problem-code';

interface Mapped {
  status: number;
  code: ErrorCode;
  detail: string;
}

const INTERNAL_DETAIL = 'An unexpected error occurred.';

/** Single global filter (spec FR-9): every error becomes RFC 9457 problem+json; no stack traces or SQL. */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<IncomingMessage>();
    const response = http.getResponse<ServerResponse>();
    const { status, code, detail } = this.map(exception);

    const requestId = requestIdOf(request);
    const body: ProblemDetails = {
      type: 'about:blank',
      title: STATUS_CODES[status] ?? 'Error',
      status,
      detail,
      code,
      requestId,
      ...(exception instanceof ValidationFailedError ? { errors: exception.errors } : {}),
    };

    recordProblemCode(response, code);
    response.statusCode = status;
    response.setHeader('Content-Type', 'application/problem+json');
    // pino-http sets the header for routed requests; requests rejected before it (unknown path outside the prefix, malformed
    // JSON) would otherwise carry a requestId in the body only (spec AC-23).
    if (!response.hasHeader(REQUEST_ID_HEADER)) response.setHeader(REQUEST_ID_HEADER, requestId);
    response.end(JSON.stringify(body));
  }

  private map(exception: unknown): Mapped {
    if (exception instanceof DomainError) {
      return { status: exception.status, code: exception.code, detail: exception.message };
    }
    if (exception instanceof HttpException && exception.getStatus() < 500) {
      const status = exception.getStatus();
      const code = status === 404 ? ERROR_CODES.ROUTE_NOT_FOUND : ERROR_CODES.VALIDATION_ERROR;
      return { status, code, detail: frameworkDetail(status) };
    }
    this.logger.error(exception instanceof Error ? exception : String(exception));
    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      code: ERROR_CODES.INTERNAL_ERROR,
      detail: INTERNAL_DETAIL,
    };
  }
}

/** Fixed texts: framework messages can echo request content (e.g. body-parser snippets of the JSON). */
function frameworkDetail(status: number): string {
  if (status === 404) return 'No route matches this method and path.';
  return 'The request could not be processed.';
}

/** `req.id` is set by pino-http (`assignRequestId`); the fallback covers errors raised before that middleware. */
function requestIdOf(request: IncomingMessage): string {
  return typeof request.id === 'string'
    ? request.id
    : resolveRequestId(request.headers[REQUEST_ID_HEADER.toLowerCase()]);
}
