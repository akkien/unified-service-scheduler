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
          'application/problem+json': { schema: { $ref: getSchemaPath(ProblemDetailsDoc) } },
        },
      }),
    ),
  );
}
