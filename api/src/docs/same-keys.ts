/**
 * Compile-time check that an OpenAPI documentation class has exactly the keys of the interface it documents. `implements`
 * alone catches a key added to the interface, but not a key removed from it (the stale `@ApiProperty` would stay in the
 * schema). Usage: `export type XDocKeys = AssertSameKeys<XDoc, X>;` — fails to compile when the key sets differ.
 */
export type SameKeys<Doc, Interface> = [
  Exclude<keyof Doc, keyof Interface>,
  Exclude<keyof Interface, keyof Doc>,
] extends [never, never]
  ? true
  : false;

/**
 * The constraint does the check: every key of `Doc` must exist on `Interface` (an extra, stale key must be `never`). Missing
 * keys are caught by `implements` on the class itself; optional keys stay optional.
 */
export type AssertSameKeys<
  Doc extends Partial<Record<keyof Interface, unknown>> &
    Record<Exclude<keyof Doc, keyof Interface>, never>,
  Interface,
> = Doc;
