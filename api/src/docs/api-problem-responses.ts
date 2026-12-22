import { STATUS_CODES } from 'node:http';
import { applyDecorators } from '@nestjs/common';
import { ApiExtraModels, ApiResponse, getSchemaPath } from '@nestjs/swagger';
import { ERROR_CODES, type ErrorCode } from '../common/errors/error-codes';
import { ProblemDetailsDoc } from '../common/errors/problem-details.doc';

export interface ProblemResponse {
  readonly status: 400 | 404 | 409 | 422 | 500 | 503;
  /** The catalogue codes this endpoint can return with that status. */
  readonly codes: readonly ErrorCode[];
}

/** Any route can fail unexpectedly; the filter answers `500 INTERNAL_ERROR` without details (spec FR-9). */
const INTERNAL: ProblemResponse = { status: 500, codes: [ERROR_CODES.INTERNAL_ERROR] };

/**
 * One Swagger UI example per code (selectable): the body shape of spec FR-9. `detail` is a placeholder — the real texts live in the error
 * classes and are not copied here; `errors[]` is shown for `VALIDATION_ERROR` only.
 */
function problemExamples(
  status: number,
  codes: readonly ErrorCode[],
): Record<string, { summary: string; value: object }> {
  return Object.fromEntries(
    codes.map((code) => [
      code,
      {
        summary: code,
        value: {
          type: 'about:blank',
          title: STATUS_CODES[status] ?? 'Error',
          status,
          detail: `Explains this ${code} for the client; act on \`code\`, not on this text.`,
          code,
          requestId: 'demo-req-001',
          ...(code === ERROR_CODES.VALIDATION_ERROR
            ? {
                errors: [
                  {
                    field: 'startTime',
                    messages: ['startTime must be an ISO-8601 date-time with an offset'],
                  },
                ],
              }
            : {}),
        },
      },
    ]),
  );
}

/**
 * Documents `application/problem+json` error responses (spec FR-9) and the codes each status can carry; `500` is always added.
 * Use on a method for its own statuses, or on a controller class (no arguments) for the `500` of every route.
 */
export function ApiProblemResponses(
  ...responses: ProblemResponse[]
): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ApiExtraModels(ProblemDetailsDoc),
    ...[...responses, INTERNAL].map(({ status, codes }) =>
      ApiResponse({
        status,
        description: `Problem details; \`code\` is one of: ${codes.map((code) => `\`${code}\``).join(', ')}`,
        content: {
          'application/problem+json': {
            schema: { $ref: getSchemaPath(ProblemDetailsDoc) },
            examples: problemExamples(status, codes),
          },
        },
      }),
    ),
  );
}
