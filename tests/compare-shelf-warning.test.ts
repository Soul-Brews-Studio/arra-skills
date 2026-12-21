// If the server read a different shelf than this process (another machine), the report warns instead of comparing silently.
import { expect, test } from 'bun:test';
import { formatRows, type Row } from '../scripts/compare-lib.ts';

const row = (plugin: number, lexical: number): Row =>
  ({ q: 'x', mode: 'hybrid', plugin: ['a'], lexical: ['a'], overlap: 1, sameTop1: true, total: { plugin, lexical } });

test('different skill counts on the two sides print a warning; equal counts do not', () => {
  expect(formatRows([row(585, 493)])).toContain('warning: the two sides saw different shelves (plugin/lexical skill counts: 585/493)');
  expect(formatRows([row(493, 493)])).not.toContain('warning');
});
