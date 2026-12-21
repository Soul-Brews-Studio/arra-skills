// With an embedder: lexical and vectors are blended, and the answer says so.
import { beforeEach, describe, expect, test } from 'bun:test';
import { search } from '../index.ts';
import { api, freshEnv, skill, type Env } from './helpers.ts';
import { fakeHost } from './fake-embedder.ts';

let e: Env;
beforeEach(() => { e = freshEnv(); });
const ask = (q: string, host?: unknown, k?: number) => api(search, { q, ...(k ? { k } : {}) }, undefined, host) as Promise<any>;

function shelf() {
  skill(e.claude, 'audio-to-text', { description: 'Transcribe audio files to text (speech to text) with a pool of keys', body: 'Steps for audio.' });
  skill(e.claude, 'cpu-hog', { description: 'Stop a runaway CPU hog', body: 'Find the pid and stop it.' });
  skill(e.claude, 'cook-rice', { description: 'Cook rice well', body: 'Wash, boil, rest.' });
  skill(e.claude, 'remote-capture', { description: 'Take a screenshot of a remote mac', body: 'Use the capture tool.' });
}

describe('hybrid search', () => {
  test('a Thai query that shares no word with the English description finds it by vector; lexical alone finds nothing', async () => {
    shelf();
    const lexical = await ask('ถอดเสียงจากไฟล์ประชุม');
    expect(lexical.results).toEqual([]);
    const r = await ask('ถอดเสียงจากไฟล์ประชุม', fakeHost().host);
    expect(r.mode).toBe('hybrid');
    expect(r.results.map((x: any) => x.name)).toEqual(['audio-to-text']);
    expect(r.results[0]).toMatchObject({ lexical: null, matched: ['vector'] });
    expect(r.results[0].cosine).toBeGreaterThan(0.9);
    expect(r.reason).toBeUndefined();
  });

  test('a synonym ("processor" for "CPU") is bridged, and the answer reports what the vectors covered', async () => {
    shelf();
    const r = await ask('processor', fakeHost().host);
    expect(r.results[0].name).toBe('cpu-hog');
    expect(r.vectors).toEqual({ model: 'bge-m3/fake-1', skills: 4, cached: 0, embedded: 4, pending: 0 });
    expect(r.total).toBe(4);
  });

  test('a skill both lists agree on has lexical AND cosine, and outranks one that only one list found', async () => {
    shelf();
    skill(e.claude, 'weather-notes', { description: 'Notes about the weather', body: 'A note that mentions the cpu once.' });
    const r = await ask('cpu', fakeHost().host, 5);
    expect(r.results.map((x: any) => x.name)).toEqual(['cpu-hog', 'weather-notes']);
    const [both, lexOnly] = r.results;
    expect(both.matched).toContain('vector');
    expect(both.matched).toContain('name');
    expect(both.lexical).toBeGreaterThan(0);
    expect(both.cosine).toBeGreaterThan(0.3);
    expect(lexOnly.cosine).toBeNull();                 // found by the lexical list only
    expect(lexOnly.matched).not.toContain('vector');
    expect(both.score).toBeGreaterThan(lexOnly.score);
  });

  test('a vector match outranks lexical-only matches that the lexical list put first', async () => {
    skill(e.claude, 'forecast-a', { description: 'Weekly numbers' });
    skill(e.claude, 'forecast-b', { description: 'Daily numbers' });
    skill(e.claude, 'brolly', { description: 'Umbrella shop finder' });
    const lexical = await ask('forecast umbrella');
    expect(lexical.results.map((x: any) => x.name)).toEqual(['forecast-a', 'forecast-b', 'brolly']);
    const r = await ask('forecast umbrella', fakeHost().host);
    expect(r.results.map((x: any) => x.name)).toEqual(['brolly', 'forecast-a', 'forecast-b']);
    expect(r.results[0]).toMatchObject({ matched: ['description', 'vector'] });
  });

  test('a query that is near nothing does not return "the nearest skill": below the cosine floor is no match', async () => {
    shelf();
    const r = await ask('zzzz qqqq', fakeHost().host);
    expect(r.mode).toBe('hybrid');
    expect(r.results).toEqual([]);
  });

  test('k limits a hybrid answer, and the query is embedded as a query, the skills as passages, with the model named', async () => {
    shelf();
    const f = fakeHost();
    expect((await ask('cpu processor screenshot', f.host, 1)).results.length).toBe(1);
    expect(f.calls[0]).toEqual({ texts: ['cpu processor screenshot'], type: 'query', model: 'bge-m3' });
    expect(f.calls[1].type).toBe('passage');
    expect(f.calls[1].texts).toContain('cook-rice\nCook rice well');     // "name + description", nothing else
  });
});
