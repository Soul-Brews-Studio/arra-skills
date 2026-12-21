// A plugin that answered lexical-only must say why in the report: the comparison is then not hybrid vs lexical.
import { beforeEach, expect, test } from 'bun:test';
import { compareRows, formatRows } from '../scripts/compare-lib.ts';
import { searchSkills } from '../sk-search.ts';
import { freshEnv, skill, type Env } from './helpers.ts';

let e: Env;
beforeEach(() => { e = freshEnv(); });

test('the plugin reason is carried into the row and printed; the summary counts no hybrid answer', async () => {
  skill(e.claude, 'cpu-hog', { description: 'Stop a runaway CPU hog' });
  const rows = await compareRows(['cpu'], (q, k) => searchSkills(q, k), 3);
  expect(rows[0].mode).toBe('lexical');
  expect(rows[0].note).toContain('no embedder');
  const text = formatRows(rows);
  expect(text).toContain('plugin=lexical (no embedder');
  expect(text).toContain('plugin hybrid in 0');
  expect(text).toContain('top-3 overlap 1/3');
});
