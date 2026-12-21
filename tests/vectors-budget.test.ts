// A cold shelf is not embedded in one call: skills past the time budget stay pending and the next search continues.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { search } from '../index.ts';
import { api, freshEnv, skill, type Env } from './helpers.ts';
import { fakeHost } from './fake-embedder.ts';

let e: Env;
beforeEach(() => { e = freshEnv(); for (let i = 0; i < 70; i++) skill(e.claude, `tool-${String(i).padStart(2, '0')}`, { description: `cpu tool number ${i}` }); });
afterEach(() => { delete process.env.ARRA_SKILLS_EMBED_BUDGET_MS; });
const ask = (host: unknown) => api(search, { q: 'cpu tool' }, undefined, host) as Promise<any>;

describe('embedding budget', () => {
  test('a spent budget stops after the batch in flight: hybrid on what is embedded, the rest pending, and the next call finishes', async () => {
    process.env.ARRA_SKILLS_EMBED_BUDGET_MS = '25';
    const slow = fakeHost({ delayMs: 80 });
    const r = await ask(slow.host);
    expect(r.mode).toBe('hybrid');
    expect(r.vectors).toMatchObject({ skills: 70, embedded: 32, pending: 38 });
    expect(slow.calls.filter((c) => c.type === 'passage').length).toBe(1);
    process.env.ARRA_SKILLS_EMBED_BUDGET_MS = '100000';
    const next = await ask(fakeHost().host);
    expect(next.vectors).toMatchObject({ cached: 32, embedded: 38, pending: 0 });
  });

  test('a budget of zero embeds no skill: lexical, and the reason names the budget', async () => {
    process.env.ARRA_SKILLS_EMBED_BUDGET_MS = '0';
    const r = await ask(fakeHost({ delayMs: 5 }).host);
    expect(r.mode).toBe('lexical');
    expect(r.reason).toMatch(/budget/);
    expect(r.results.length).toBe(5);
  });
});
