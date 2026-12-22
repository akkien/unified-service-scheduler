import { createHash } from 'node:crypto';

/**
 * SHA-256 hex of a request body as received (spec FR-7, ADR-0008): the JSON body the server parsed, re-serialised compactly in the
 * client's field order. Whitespace of the original JSON does not matter; reordered fields or reformatted values are a different body.
 */
export function requestHash(body: unknown): string {
  return createHash('sha256').update(JSON.stringify(body)).digest('hex');
}
