import { beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { add, list, remove, search, sources } from '../index.ts';
import { api, freshEnv, mcp, skill, type Env } from './helpers.ts';

let e: Env;
beforeEach(() => { e = freshEnv(); });

describe('sources', () => {
  test('lists the two defaults: the writable store and the read-only claude shelf', async () => {
    const r: any = await api(sources);
    expect(r.sources.map((s: any) => [s.id, s.path, s.writable])).toEqual([['store', e.store, true], ['claude', e.claude, false]]);
    expect(existsSync(join(e.home, 'sources.json'))).toBe(false);   // reading never writes
  });

  test('add with from_path registers a folder as a new READ-ONLY source, saved in sources.json', async () => {
    const shelf = join(e.outside, 'team-shelf'); skill(shelf, 'team-skill', { description: 'from the team' });
    const r: any = await api(add, {}, { from_path: shelf });
    expect(r.added_source).toMatchObject({ id: 'team-shelf', writable: false, skills: 1 });
    expect(JSON.parse(readFileSync(join(e.home, 'sources.json'), 'utf8')).sources.map((s: any) => s.id)).toEqual(['store', 'claude', 'team-shelf']);
    expect(((await api(list)) as any).skills.find((s: any) => s.name === 'team-skill')).toMatchObject({ source: 'team-shelf' });
    expect(((await api(search, { q: 'team' })) as any).results[0].name).toBe('team-skill');
    expect(await api(remove, {}, { skill: 'team-skill' })).toMatchObject({ ok: false, status: 403 });
    expect(await api(add, {}, { name: 'team-skill', description: 'd' })).toMatchObject({ ok: false, status: 409 });
  });

  test('sources op=add works over MCP with path or from_path, and an id can be given', async () => {
    skill(join(e.outside, 'p'), 'x');
    const r: any = await mcp(sources, { action: 'sources', op: 'add', path: join(e.outside, 'p'), source_id: 'mine' });
    expect(r.added_source.id).toBe('mine');
  });

  test('add refuses: a missing folder, a relative path, a skill folder itself, a duplicate', async () => {
    const shelf = join(e.outside, 's'); const dir = skill(shelf, 'one');
    expect(await api(add, {}, { from_path: join(e.outside, 'nope') })).toMatchObject({ ok: false, status: 404 });
    expect(await api(add, {}, { from_path: 'relative/dir' })).toMatchObject({ ok: false, status: 400 });
    expect(await api(add, {}, { from_path: dir })).toMatchObject({ ok: false, status: 400 });
    await api(add, {}, { from_path: shelf });
    expect(await api(add, {}, { from_path: shelf })).toMatchObject({ ok: false, status: 409 });
  });

  test('remove only unregisters: the folder and its skills stay on disk', async () => {
    const shelf = join(e.outside, 's'); skill(shelf, 'keep-me');
    await api(add, {}, { from_path: shelf, source_id: 'temp' });
    const r: any = await api(sources, {}, { op: 'remove', source_id: 'temp' });
    expect(r.removed_source).toBe('temp');
    expect(existsSync(join(shelf, 'keep-me', 'SKILL.md'))).toBe(true);
    expect(((await api(list)) as any).count).toBe(0);
  });

  test('the store cannot be removed; an unknown id and a bad op are errors', async () => {
    expect(await api(sources, {}, { op: 'remove', source_id: 'store' })).toMatchObject({ ok: false, status: 403 });
    expect(await api(sources, {}, { op: 'remove', source_id: 'ghost' })).toMatchObject({ ok: false, status: 404 });
    expect(await api(sources, { op: 'explode' })).toMatchObject({ ok: false, status: 400 });
  });

  test('a registered source that was claude can be unregistered, and then its skills are gone from the list', async () => {
    skill(e.claude, 'c1');
    await api(sources, {}, { op: 'remove', source_id: 'claude' });
    expect(((await api(list)) as any).count).toBe(0);
    expect(existsSync(join(e.claude, 'c1', 'SKILL.md'))).toBe(true);
  });

  test('a source earlier in the file wins a name clash', async () => {
    const shelf = join(e.outside, 'later'); skill(shelf, 'dup', { description: 'later shelf' }); skill(e.claude, 'dup', { description: 'claude shelf' });
    await api(add, {}, { from_path: shelf });
    const r: any = await api(list);
    expect(r.skills[0]).toMatchObject({ source: 'claude', description: 'claude shelf' });
    expect(r.shadowed[0]).toMatchObject({ source: 'later', shadowed_by: 'claude' });
  });
});
