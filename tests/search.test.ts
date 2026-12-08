import { beforeEach, describe, expect, test } from 'bun:test';
import { search, add } from '../index.ts';
import { tokens } from '../sk-search.ts';
import { api, freshEnv, skill, type Env } from './helpers.ts';

let e: Env;
beforeEach(() => { e = freshEnv(); });
const names = async (q: string, k?: number) => ((await api(search, { q, ...(k ? { k } : {}) })) as any).results.map((r: any) => r.name);

describe('search', () => {
  test('a Thai query finds a Thai skill, and the segmenter splits Thai words', async () => {
    expect(tokens('วาดแผนภาพ ascii-diagram')).toEqual(['วาด', 'แผนภาพ', 'ascii', 'diagram']);
    skill(e.claude, 'draw-diagram', { description: 'วาดแผนภาพ ascii สำหรับระบบ', body: '# วาด\n\nวาดแผนภาพสถาปัตยกรรม' });
    skill(e.claude, 'cook-rice', { description: 'หุงข้าว', body: 'หุงข้าวให้อร่อย' });
    skill(e.claude, 'other', { description: 'unrelated english words' });
    const r: any = await api(search, { q: 'วาด ascii diagram' });
    expect(r.results[0].name).toBe('draw-diagram');
    expect(r.results.map((x: any) => x.name)).not.toContain('cook-rice');
    expect(r.mode).toBe('lexical');
  });

  test('name outweighs description, description outweighs body', async () => {
    skill(e.claude, 'in-body', { description: 'nothing here', body: 'the word worktree appears here' });
    skill(e.claude, 'in-desc', { description: 'manages a worktree for you', body: 'nothing' });
    skill(e.claude, 'worktree', { description: 'plain', body: 'nothing' });
    expect(await names('worktree')).toEqual(['worktree', 'in-desc', 'in-body']);
    const top: any = ((await api(search, { q: 'worktree' })) as any).results;
    expect(top.map((x: any) => x.matched)).toEqual([['name'], ['description'], ['body']]);
  });

  test('prefix bonus: a name that starts with the token beats one that only has a word starting with it', async () => {
    skill(e.claude, 'my-server', { description: 'x', body: 'y' });      // alphabetically first, so only the bonus can put the other on top
    skill(e.claude, 'server-tools', { description: 'x', body: 'y' });
    expect(await names('serv')).toEqual(['server-tools', 'my-server']);
  });

  test('a skill that matches more of the query tokens ranks higher', async () => {
    skill(e.claude, 'both', { description: 'book teaser maker' });
    skill(e.claude, 'one', { description: 'book printer' });
    expect((await names('book teaser'))).toEqual(['both', 'one']);
  });

  test('k limits the results (default 5) and a missing q is a 400', async () => {
    for (let i = 0; i < 8; i++) skill(e.claude, `tool-${i}`, { description: 'tool for things' });
    expect((await names('tool')).length).toBe(5);
    expect((await names('tool', 3)).length).toBe(3);
    expect((await names('tool', 100)).length).toBe(8);
    expect(await api(search, { q: '  ' })).toMatchObject({ ok: false, status: 400 });
  });

  test('no match is an empty list, not an error', async () => {
    skill(e.claude, 'a');
    expect(((await api(search, { q: 'qqqzzz' })) as any).results).toEqual([]);
  });

  test('an edit shows in search on the next call; so does a skill added through add', async () => {
    const dir = skill(e.claude, 'edit-me', { description: 'old words' });
    expect(await names('zebra')).toEqual([]);
    skill(e.claude, 'edit-me', { description: 'now mentions zebra' });
    expect(await names('zebra')).toEqual(['edit-me']);
    await api(add, {}, { name: 'fresh-skill', description: 'catalogues giraffes', body: 'long necks' });
    expect(await names('giraffes')).toEqual(['fresh-skill']);
    expect(dir).toBeTruthy();
  });
});
