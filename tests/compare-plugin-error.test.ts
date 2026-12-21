// When the plugin side cannot be reached, the row says so and the lexical side is still there.
import { beforeEach, expect, test } from 'bun:test';
import { compareRows, formatRows } from '../scripts/compare-lib.ts';
import { freshEnv, skill, type Env } from './helpers.ts';

let e: Env;
beforeEach(() => { e = freshEnv(); });

test('a failing plugin search is an error row with the message, lexical results kept', async () => {
  skill(e.claude, 'cpu-hog', { description: 'Stop a runaway CPU hog' });
  const rows = await compareRows(['cpu'], async () => { throw new Error('connection refused'); }, 3);
  expect(rows[0]).toMatchObject({ mode: 'error', note: 'connection refused', plugin: [], lexical: ['cpu-hog'], overlap: 0 });
  expect(formatRows(rows)).toContain('plugin=error (connection refused)');
});
