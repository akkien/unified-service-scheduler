import {
  type ArgumentsHost,
  BadRequestException,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { DomainError, ERROR_CODES, type ProblemDetails, ValidationFailedError } from '../errors';
import { problemCodeOf } from './problem-code';
import { ProblemDetailsFilter } from './problem-details.filter';

class SampleNotFoundError extends DomainError {
  readonly code = ERROR_CODES.ROUTE_NOT_FOUND;
  readonly status = 404;
}

interface CapturedResponse {
  status?: number;
  headers: Record<string, string>;
  body?: ProblemDetails;
}

function hostFor(requestId: string | undefined, captured: CapturedResponse): ArgumentsHost {
  const response = {
    set statusCode(code: number) {
      captured.status = code;
    },
    setHeader(name: string, value: string) {
      captured.headers[name.toLowerCase()] = value;
    },
    hasHeader(name: string) {
      return name.toLowerCase() in captured.headers;
    },
    end(body: string) {
      captured.body = JSON.parse(body) as ProblemDetails;
    },
  };
  const request = { id: requestId, headers: {} };
  return {
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
  } as unknown as ArgumentsHost;
}

function run(exception: unknown, requestId: string | undefined = 'req-1'): CapturedResponse {
  const captured: CapturedResponse = { headers: {} };
  new ProblemDetailsFilter().catch(exception, hostFor(requestId, captured));
  return captured;
}

describe('ProblemDetailsFilter', () => {
  let logError: jest.SpyInstance;

  beforeEach(() => {
    logError = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('FR-9 maps a DomainError to its status and code as application/problem+json', () => {
    const res = run(new SampleNotFoundError('Nothing here'));

    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toBe('application/problem+json');
    expect(res.body).toEqual({
      type: 'about:blank',
      title: 'Not Found',
      status: 404,
      detail: 'Nothing here',
      code: 'ROUTE_NOT_FOUND',
      requestId: 'req-1',
    });
  });

  it('AC-14 FR-9 includes errors[] for a validation failure', () => {
    const res = run(
      new ValidationFailedError([{ field: 'startTime', messages: ['must be ISO 8601'] }]),
    );

    expect(res.status).toBe(400);
    expect(res.body?.code).toBe('VALIDATION_ERROR');
    expect(res.body?.title).toBe('Bad Request');
    expect(res.body?.errors).toEqual([{ field: 'startTime', messages: ['must be ISO 8601'] }]);
  });

  it('FR-9 maps NotFoundException (unknown route) to 404 ROUTE_NOT_FOUND', () => {
    const res = run(new NotFoundException('Cannot GET /nope'));

    expect(res.status).toBe(404);
    expect(res.body?.code).toBe('ROUTE_NOT_FOUND');
  });

  it('AC-14 FR-9 maps a framework BadRequestException (e.g. malformed JSON) to 400 VALIDATION_ERROR', () => {
    const res = run(new BadRequestException('Unexpected token'));

    expect(res.status).toBe(400);
    expect(res.body?.code).toBe('VALIDATION_ERROR');
  });

  it('FR-9 keeps the status of other framework 4xx errors with code VALIDATION_ERROR', () => {
    const res = run(new PayloadTooLargeException());

    expect(res.status).toBe(413);
    expect(res.body?.code).toBe('VALIDATION_ERROR');
    expect(res.body?.title).toBe('Payload Too Large');
  });

  it('FR-9 maps an unknown error to 500 INTERNAL_ERROR without stack or message', () => {
    const error = new Error('relation "appointments" does not exist at SELECT secret');
    const res = run(error);
    const serialized = JSON.stringify(res.body);

    expect(res.status).toBe(500);
    expect(res.body?.code).toBe('INTERNAL_ERROR');
    expect(serialized).not.toContain('SELECT');
    expect(serialized).not.toContain('at ');
    expect(logError).toHaveBeenCalledWith(error);
  });

  it('AC-23 FR-9 always includes the requestId of the request', () => {
    expect(run(new Error('x'), 'abc-123').body?.requestId).toBe('abc-123');
  });

  it('AC-28 records the problem code on the response for the booking outcome log', () => {
    const response = {
      statusCode: 200,
      setHeader: () => undefined,
      hasHeader: () => true,
      end: () => undefined,
    };
    const host = {
      switchToHttp: () => ({
        getRequest: () => ({ id: 'req-1', headers: {} }),
        getResponse: () => response,
      }),
    } as unknown as ArgumentsHost;

    new ProblemDetailsFilter().catch(new SampleNotFoundError('Nothing here'), host);

    expect(problemCodeOf(response as never)).toBe('ROUTE_NOT_FOUND');
    expect(problemCodeOf({} as never)).toBeUndefined();
  });

  it('AC-23 sets X-Request-Id to the body requestId when no middleware set it (route outside the prefix, malformed JSON)', () => {
    const res = run(new SampleNotFoundError('Nothing here'), undefined);

    expect(res.headers['x-request-id']).toBe(res.body?.requestId);
    expect(res.body?.requestId).toEqual(expect.any(String));
  });

  it('AC-23 keeps an X-Request-Id header set earlier by the request middleware', () => {
    const captured: CapturedResponse = { headers: { 'x-request-id': 'req-1' } };
    new ProblemDetailsFilter().catch(
      new SampleNotFoundError('Nothing here'),
      hostFor('req-1', captured),
    );

    expect(captured.headers['x-request-id']).toBe('req-1');
    expect(captured.body?.requestId).toBe('req-1');
  });
});
