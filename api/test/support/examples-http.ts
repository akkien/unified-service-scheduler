import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const EXAMPLES_HTTP = join(__dirname, '..', '..', '..', 'docs', 'api', 'examples.http');
const UUID_VARIABLE =
  /^@(\w+)\s*=\s*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s*$/gm;

export interface ExampleIdVariable {
  name: string;
  id: string;
}

/** The `@name = <uuid>` variables declared in docs/api/examples.http (seed ids the examples rely on). */
export function exampleIdVariables(): ExampleIdVariable[] {
  return [...readFileSync(EXAMPLES_HTTP, 'utf8').matchAll(UUID_VARIABLE)].map(
    ([, name = '', id = '']) => ({ name, id }),
  );
}
