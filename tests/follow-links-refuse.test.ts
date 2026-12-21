// An opted-in root widens nothing else: other targets, link chains that end outside, "..", absolute paths stay refused.
import { beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { file, get, list } from '../index.ts';
import { api, freshEnv, linkedSkillMd, optIn, skill, type Env } from './helpers.ts';

let e: Env;
beforeEach(() => { e = freshEnv(); });
const read = (name: string, path: string) => api(file, { skill: name, path }) as Promise<any>;

describe('with an opt-in, everything outside the root is still refused', () => {
  test('a target outside the opted-in root is 403 and warned about, and its text is never returned', async () => {
    const allowed = join(e.root, 'allowed'); mkdirSync(allowed);
    linkedSkillMd(e.claude, e.outside, 'shared', '---\nname: shared\ndescription: d\n---\nTOP SECRET');
    optIn(e, [allowed]);
    const r: any = await api(get, { skill: 'shared' });
    expect(r).toMatchObject({ ok: false, status: 403 });
    expect(JSON.stringify(r)).not.toContain('TOP SECRET');
    expect(((await api(list)) as any).skills[0].warnings.join(' ')).toContain('follow_links_into');
  });

  test('a chain a -> b (inside the root) -> c (outside) is refused: only the end of the chain counts', async () => {
    const allowed = join(e.root, 'allowed'); mkdirSync(allowed);
    writeFileSync(join(e.outside, 'c.txt'), 'END OF THE CHAIN');
    symlinkSync(join(e.outside, 'c.txt'), join(allowed, 'b.txt'));     // b is inside the root but points out
    const dir = skill(e.claude, 'plain');
    symlinkSync(join(allowed, 'b.txt'), join(dir, 'a.txt'));
    optIn(e, [allowed]);
    const r = await read('plain', 'a.txt');
    expect(r).toMatchObject({ ok: false, status: 403 });
    expect(JSON.stringify(r)).not.toContain('END OF THE CHAIN');
    expect(((await api(list)) as any).skills[0].files).toEqual(['SKILL.md']);
  });

  test('a chain that ends inside the root is followed', async () => {
    const allowed = join(e.root, 'allowed'); mkdirSync(allowed);
    writeFileSync(join(allowed, 'c.txt'), 'inside');
    symlinkSync(join(allowed, 'c.txt'), join(e.outside, 'b.txt'));     // b is outside the root but ends inside
    const dir = skill(e.claude, 'plain');
    symlinkSync(join(e.outside, 'b.txt'), join(dir, 'a.txt'));
    optIn(e, [allowed]);
    expect((await read('plain', 'a.txt')).content).toBe('inside');
  });

  test('".." and absolute paths stay 400 even when the target folder is opted in', async () => {
    writeFileSync(join(e.outside, 'x.txt'), 'x');
    skill(e.claude, 'plain');
    optIn(e, [e.outside, e.claude]);
    for (const p of ['../../outside/x.txt', '../plain/SKILL.md', join(e.outside, 'x.txt'), '/etc/passwd']) {
      const r = await read('plain', p);
      expect([r.ok, r.status]).toEqual([false, 400]);
    }
  });

  test('the opt-in is per source: another source with a link into that root is still refused', async () => {
    const other = join(e.root, 'other'); mkdirSync(other);
    linkedSkillMd(other, e.outside, 'shared');
    mkdirSync(e.home, { recursive: true });
    writeFileSync(join(e.home, 'sources.json'), JSON.stringify({ sources: [
      { id: 'store', path: e.store }, { id: 'claude', path: e.claude, follow_links_into: [e.outside] }, { id: 'other', path: other }] }));
    expect(await api(get, { skill: 'shared' })).toMatchObject({ ok: false, status: 403 });
  });
});
