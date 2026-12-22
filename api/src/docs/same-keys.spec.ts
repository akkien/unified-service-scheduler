import type { AssertSameKeys, SameKeys } from './same-keys';

interface Sample {
  id: string;
  name: string;
}

describe('SameKeys', () => {
  it('ADR-0004 is true only when the documentation class and the interface have the same keys', () => {
    const same: SameKeys<{ id: string; name: string }, Sample> = true;
    const extra: SameKeys<{ id: string; name: string; stale: string }, Sample> = false;
    const missing: SameKeys<{ id: string }, Sample> = false;

    expect([same, extra, missing]).toEqual([true, false, false]);
  });

  it('ADR-0004 AssertSameKeys does not compile for a stale documented key', () => {
    // @ts-expect-error — `stale` is documented but no longer part of the interface
    type Stale = AssertSameKeys<{ id: string; name: string; stale: string }, Sample>;
    const compiled: Stale | undefined = undefined;

    expect(compiled).toBeUndefined();
  });
});
