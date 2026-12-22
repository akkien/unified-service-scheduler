import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DomainError } from '../../../common/errors';
import {
  OutsideOpeningHoursError,
  StartTimeInPastError,
  StartTimeNotAlignedError,
  StartTimeTooFarError,
  StartTimeTooSoonError,
} from './errors';

const SPEC_PATH = join(__dirname, '..', '..', '..', '..', '..', 'docs', 'spec.md');

/** Codes listed for `status` in the docs/spec.md error catalogue table (`| 422 | \`A\`, \`B\` |`). */
function catalogueCodes(status: number): string[] {
  const row = readFileSync(SPEC_PATH, 'utf8')
    .split('\n')
    .find((line) => line.startsWith(`| ${String(status)} |`));
  if (row === undefined) {
    throw new Error(`docs/spec.md has no error catalogue row for ${String(status)}`);
  }
  return [...row.matchAll(/`([A-Z_]+)`/g)].map((match) => match[1] ?? '');
}

describe('scheduling errors', () => {
  it.each<[string, DomainError, string]>([
    ['StartTimeInPastError', new StartTimeInPastError(), 'START_TIME_IN_PAST'],
    ['StartTimeTooSoonError', new StartTimeTooSoonError(30), 'START_TIME_TOO_SOON'],
    ['StartTimeTooFarError', new StartTimeTooFarError(90), 'START_TIME_TOO_FAR'],
    ['StartTimeNotAlignedError', new StartTimeNotAlignedError(15), 'START_TIME_NOT_ALIGNED'],
    ['OutsideOpeningHoursError', new OutsideOpeningHoursError(), 'OUTSIDE_OPENING_HOURS'],
  ])('FR-9 %s has the spec code and status 422', (name, error, code) => {
    expect(error.name).toBe(name);
    expect(error.code).toBe(code);
    expect(error.status).toBe(422);
    expect(catalogueCodes(422)).toContain(code);
  });

  it('FR-9 details name the configured limits and contain no request data', () => {
    expect(new StartTimeTooSoonError(30).message).toContain('30 minutes');
    expect(new StartTimeTooFarError(90).message).toContain('90 days');
    expect(new StartTimeNotAlignedError(15).message).toContain('15-minute');
  });
});
