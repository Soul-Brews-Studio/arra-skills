// The compare script puts the plugin's ranking (hybrid here) beside lexical-only, per query, and counts the overlap.
import { beforeEach, expect, test } from 'bun:test';
import { compareRows } from '../scripts/compare-lib.ts';
import { searchSkills } from '../sk-search.ts';
import { fakeHost } from './fake-embedder.ts';
import { freshEnv, skill, type Env } from './helpers.ts';

let e: Env;
beforeEach(() => { e = freshEnv(); });

test('a vector-only match shows on the plugin side and not the lexical side; a shared #1 is counted', async () => {
  skill(e.claude, 'cpu-hog', { description: 'Stop a runaway CPU hog', body: 'Find the pid.' });
  skill(e.claude, 'cook-rice', { description: 'Cook rice well', body: 'Wash, boil, rest.' });
  const { host } = fakeHost();
  const rows = await compareRows(['processor', 'cpu'], (q, k) => searchSkills(q, k, host), 3);
  expect(rows[0]).toMatchObject({ q: 'processor', mode: 'hybrid', plugin: ['cpu-hog'], lexical: [], overlap: 0, sameTop1: false });
  expect(rows[1]).toMatchObject({ q: 'cpu', mode: 'hybrid', plugin: ['cpu-hog'], lexical: ['cpu-hog'], overlap: 1, sameTop1: true });
  expect(rows[0].total).toEqual({ plugin: 2, lexical: 2 });
  expect(rows[0].note).toBeUndefined();
});
