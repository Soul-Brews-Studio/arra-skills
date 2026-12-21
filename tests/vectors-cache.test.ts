// The vector cache on disk: keyed by the sha256 of "name + description", so only a changed skill is embedded again.
import { beforeEach, describe, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { search } from '../index.ts';
import { sha256 } from '../sk-files.ts';
import { cachePath } from '../sk-vectors.ts';
import { api, freshEnv, skill, type Env } from './helpers.ts';
import { fakeHost } from './fake-embedder.ts';

let e: Env;
beforeEach(() => {
  e = freshEnv();
  skill(e.claude, 'cpu-hog', { description: 'Stop a runaway CPU hog' });
  skill(e.claude, 'cook-rice', { description: 'Cook rice' });
  skill(e.claude, 'remote-capture', { description: 'Take a screenshot' });
});
const ask = (host: unknown, q = 'cpu') => api(search, { q }, undefined, host) as Promise<any>;
const items = () => JSON.parse(readFileSync(cachePath(), 'utf8')).items as Record<string, string>;

describe('only what changed is embedded again', () => {
  test('the first search embeds every skill and writes the cache; the second embeds none of them', async () => {
    const first = fakeHost();
    expect((await ask(first.host)).vectors).toMatchObject({ cached: 0, embedded: 3, pending: 0 });
    expect(first.passages().length).toBe(3);
    expect(Object.keys(items()).sort()).toEqual(['cook-rice\nCook rice', 'cpu-hog\nStop a runaway CPU hog', 'remote-capture\nTake a screenshot'].map(sha256).sort());
    const second = fakeHost();
    expect((await ask(second.host)).vectors).toMatchObject({ cached: 3, embedded: 0, pending: 0 });
    expect(second.passages()).toEqual([]);
    expect(second.calls.map((c) => c.type)).toEqual(['query']);          // only the question is embedded
  });

  test('an edited description re-embeds that one skill; an edit of the body does not re-embed anything', async () => {
    await ask(fakeHost().host);
    skill(e.claude, 'cook-rice', { description: 'Cook rice and noodles' });
    const a = fakeHost();
    await ask(a.host);
    expect(a.passages()).toEqual(['cook-rice\nCook rice and noodles']);
    skill(e.claude, 'cook-rice', { description: 'Cook rice and noodles', body: 'A new, longer body that changes the SKILL.md sha256.' });
    const b = fakeHost();
    expect((await ask(b.host)).vectors).toMatchObject({ embedded: 0, cached: 3 });
    expect(b.passages()).toEqual([]);
  });

  test('a new skill is embedded alone; a removed or replaced one leaves the cache on the next write', async () => {
    await ask(fakeHost().host);
    skill(e.claude, 'new-skill', { description: 'Brand new' });
    const f = fakeHost();
    await ask(f.host);
    expect(f.passages()).toEqual(['new-skill\nBrand new']);
    expect(Object.keys(items()).length).toBe(4);
    skill(e.claude, 'cook-rice', { description: 'Cook pasta' });           // the old text of cook-rice is now dead weight
    await ask(fakeHost().host);
    expect(Object.keys(items()).length).toBe(4);
    expect(Object.keys(items())).not.toContain(sha256('cook-rice\nCook rice'));
  });

  test('another model starts a fresh cache (vectors of one model are never compared with another model\'s)', async () => {
    await ask(fakeHost().host);
    const other = fakeHost({ models: { 'bge-m3': { collection: 'c', model: 'fake-2' } } });
    expect((await ask(other.host)).vectors).toMatchObject({ model: 'bge-m3/fake-2', cached: 0, embedded: 3 });
    expect(JSON.parse(readFileSync(cachePath(), 'utf8')).model).toBe('bge-m3/fake-2');
  });

  test('without bge-m3 the first configured model is used and named in the call', async () => {
    const f = fakeHost({ models: { zeta: { collection: 'z', model: 'm-z' }, alpha: { collection: 'a', model: 'm-a' } } });
    expect((await ask(f.host)).vectors.model).toBe('zeta/m-z');
    expect(new Set(f.calls.map((c) => c.model))).toEqual(new Set(['zeta']));
  });

  test('a damaged or foreign cache file is rebuilt, never trusted or fatal', async () => {
    await ask(fakeHost().host);
    for (const junk of ['{ not json', '[]', JSON.stringify({ v: 2, model: 'bge-m3/fake-1', items: {} }), JSON.stringify({ v: 1, model: 'bge-m3/fake-1', items: null })]) {
      writeFileSync(cachePath(), junk);
      const f = fakeHost();
      const r = await ask(f.host);
      expect(r.mode).toBe('hybrid');
      expect(r.vectors).toMatchObject({ cached: 0, embedded: 3 });
    }
    expect(Object.keys(items()).length).toBe(3);
  });

  test('the cache lives under ARRA_SKILLS_HOME and holds no skill text, only hashes and vectors', async () => {
    await ask(fakeHost().host);
    expect(cachePath().startsWith(e.home)).toBe(true);
    expect(readFileSync(cachePath(), 'utf8')).not.toContain('runaway');
  });
});
