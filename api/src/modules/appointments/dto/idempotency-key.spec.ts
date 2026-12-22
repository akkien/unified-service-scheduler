import { ValidationFailedError } from '../../../common/errors';
import { IDEMPOTENCY_KEY_HEADER, parseIdempotencyKey } from './idempotency-key';

function fieldsOf(value: unknown): string[] {
  try {
    parseIdempotencyKey(value);
  } catch (error) {
    if (error instanceof ValidationFailedError) return error.errors.map((e) => e.field);
    throw error;
  }
  return [];
}

describe('parseIdempotencyKey (FR-1, decision 1)', () => {
  it('FR-1 no header → undefined (the key is optional)', () => {
    expect(parseIdempotencyKey(undefined)).toBeUndefined();
  });

  it.each([
    ['a UUID', '0190a5b2-7c3d-7e4f-8a9b-0c1d2e3f4a5b'],
    ['1 character', 'k'],
    ['128 characters', 'k'.repeat(128)],
    ['every printable ASCII character', '!~demo-ok_001.{}"#$%&\'()*+,/:;<=>?@[\\]^`|'],
  ])('FR-1 accepts %s', (_, key) => {
    expect(parseIdempotencyKey(key)).toBe(key);
  });

  it.each([
    ['empty', ''],
    ['129 characters', 'k'.repeat(129)],
    ['a space', 'demo key'],
    ['a tab', 'demo\tkey'],
    ['a non-ASCII character', 'clé-001'],
    ['a repeated header (Node joins it as "a, b")', 'a, b'],
  ])('FR-1 rejects %s with 400 VALIDATION_ERROR naming the header', (_, key) => {
    expect(fieldsOf(key)).toEqual([IDEMPOTENCY_KEY_HEADER]);
  });
});
