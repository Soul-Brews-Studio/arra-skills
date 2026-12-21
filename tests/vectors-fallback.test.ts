// No embedder, or one that fails: lexical only, the same hits as before, and the answer says why.
import { beforeEach, describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { search } from '../index.ts';
import { cachePath } from '../sk-vectors.ts';
import { api, freshEnv, skill, type Env } from './helpers.ts';
import { fakeHost } from './fake-embedder.ts';

let e: Env;
beforeEach(() => { e = freshEnv(); skill(e.claude, 'cpu-hog', { description: 'Stop a runaway CPU hog' }); skill(e.claude, 'cook-rice', { description: 'Cook rice' }); });
const ask = (host?: unknown, q = 'cpu') => api(search, { q }, undefined, host) as Promise<any>;

describe('lexical only, and it says why', () => {
  test('no host at all, a host without vector, and an old host: mode lexical + reason, same hits', async () => {
    const plain = await ask(undefined);
    expect(plain.mode).toBe('lexical');
    expect(plain.reason).toMatch(/no host\.vector/);
    expect(plain.reason).toMatch(/0\.2\.2/);
    for (const host of [{}, { vector: undefined }, { vector: {} }]) {
      const r = await ask(host);
      expect([r.mode, r.reason]).toEqual(['lexical', plain.reason]);
      expect(r.results).toEqual(plain.results);
    }
    expect(plain.results.map((x: any) => x.name)).toEqual(['cpu-hog']);
  });

  const broken: [string, any, RegExp][] = [
    ['no embedding model configured', fakeHost({ models: {} }).host, /no embedding model is configured/],
    ['models() throws', { vector: { models: async () => { throw new Error('config unreadable'); }, embed: async () => [] } }, /embedder failed: config unreadable/],
    ['the embedder is down for the query', fakeHost({ failOn: () => true }).host, /embedder failed: embedder is down/],
    ['the embedder is down for the skills only', fakeHost({ failOn: (_t, type) => type === 'passage' }).host, /embedder failed: embedder is down/],
    ['it returns the wrong number of vectors', { vector: { models: async () => ({ m: {} }), embed: async () => [[1, 2]] } }, /returned 1 vectors for 2 texts/],
    ['it returns a vector with a NaN', { vector: { models: async () => ({ m: {} }), embed: async (t: string[]) => t.map(() => [NaN]) } }, /finite numbers/],
  ];
  for (const [label, host, why] of broken) {
    test(`${label}: lexical, the reason, the same hits, no cache written`, async () => {
      const r = await ask(host);
      expect(r.mode).toBe('lexical');
      expect(r.reason).toMatch(why);
      expect(r.results.map((x: any) => x.name)).toEqual(['cpu-hog']);
      expect(r.results[0].cosine).toBeUndefined();     // the lexical shape is unchanged
      expect(existsSync(cachePath())).toBe(false);
    });
  }

  test('a search must never fail because of the embedder: the throw becomes an answer, not { ok:false }', async () => {
    const r = await ask({ vector: { models: async () => { throw new Error('boom'); }, embed: async () => { throw new Error('boom'); } } });
    expect(r.ok).not.toBe(false);
    expect(r.results.length).toBe(1);
  });

  test('a partial failure (the first batch of skills embedded, the next fails) is hybrid and reports the error and the pending count', async () => {
    for (let i = 0; i < 40; i++) skill(e.claude, `extra-${i}`, { description: `cpu helper number ${i}` });
    let passageCalls = 0;
    const f = fakeHost({ failOn: (_t, type) => type === 'passage' && ++passageCalls === 2 });
    const r = await ask(f.host);
    expect(r.mode).toBe('hybrid');
    expect(r.vectors).toMatchObject({ skills: 42, embedded: 32, pending: 10, error: 'embedder failed: embedder is down' });
  });
});
