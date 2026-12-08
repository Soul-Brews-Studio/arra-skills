import { beforeEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { list } from '../index.ts';
import { api, freshEnv, skill, type Env } from './helpers.ts';

let e: Env;
beforeEach(() => { e = freshEnv(); });

describe('list', () => {
  test('lists every skill of every source with name, source, description, files and the SKILL.md hash', async () => {
    skill(e.claude, 'alpha', { description: 'First one', files: { 'refs/a.md': 'x', 'run.sh': '#!/bin/sh' } });
    skill(e.store, 'beta', { description: 'Second one' });
    const r: any = await api(list);
    expect(r.count).toBe(2);
    expect(r.skills.map((s: any) => [s.name, s.source, s.description])).toEqual([['beta', 'store', 'Second one'], ['alpha', 'claude', 'First one']]);
    const a = r.skills.find((s: any) => s.name === 'alpha');
    expect(a.files).toEqual(['SKILL.md', 'refs/a.md', 'run.sh']);   // SKILL.md first, the rest sorted
    expect(a.skill_md.sha256).toBe(createHash('sha256').update(readFileSync(join(e.claude, 'alpha', 'SKILL.md'))).digest('hex'));
    expect(a.skill_md.size).toBe(readFileSync(join(e.claude, 'alpha', 'SKILL.md')).length);
    expect(r.sources.map((s: any) => [s.id, s.writable, s.skills])).toEqual([['store', true, 1], ['claude', false, 1]]);
  });

  test('a missing store or shelf is not an error', async () => {
    rmSync(e.claude, { recursive: true });
    const r: any = await api(list);
    expect(r.count).toBe(0);
    expect(r.missing_sources.sort()).toEqual(['claude', 'store']);
  });

  test('keeps other frontmatter keys under meta', async () => {
    skill(e.claude, 'rich', { fm: 'name: rich\ndescription: d\nlicense: MIT\ntags:\n  - a\n  - b\n' });
    const s: any = ((await api(list)) as any).skills[0];
    expect(s.meta).toEqual({ license: 'MIT', tags: ['a', 'b'] });
  });

  test('a skill folder without SKILL.md and a dot folder are not skills', async () => {
    mkdirSync(join(e.claude, 'empty-dir')); mkdirSync(join(e.claude, '.hidden'));
    writeFileSync(join(e.claude, 'loose-file.md'), 'x');
    skill(e.claude, '.dotskill');
    expect(((await api(list)) as any).count).toBe(0);
  });

  test('junk is not listed: dotfiles, __pycache__, *.pyc, node_modules', async () => {
    skill(e.claude, 'clean', { files: { '.env': 's', '.git/config': 'x', '__pycache__/m.cpython-312.pyc': 'b', 'tool.pyc': 'b', 'node_modules/p/index.js': 'x', 'scripts/real.py': 'print(1)' } });
    const s: any = ((await api(list)) as any).skills[0];
    expect(s.files).toEqual(['SKILL.md', 'scripts/real.py']);
  });

  test('a name in two sources: the first source wins and the other is listed as shadowed', async () => {
    skill(e.store, 'dup', { description: 'from the store' });
    skill(e.claude, 'dup', { description: 'from claude' });
    const r: any = await api(list);
    expect(r.count).toBe(1);
    expect(r.skills[0]).toMatchObject({ name: 'dup', source: 'store', description: 'from the store' });
    expect(r.shadowed).toEqual([{ name: 'dup', source: 'claude', dir: join(e.claude, 'dup'), shadowed_by: 'store' }]);
  });

  test('a skill added, edited or removed on disk shows on the very next call, with no restart', async () => {
    skill(e.claude, 'one', { description: 'v1' });
    expect(((await api(list)) as any).count).toBe(1);
    skill(e.claude, 'two');                                       // new
    let r: any = await api(list);
    expect(r.skills.map((s: any) => s.name)).toEqual(['one', 'two']);
    skill(e.claude, 'one', { description: 'v2 edited and longer' });   // edited (size changes)
    r = await api(list);
    expect(r.skills.find((s: any) => s.name === 'one').description).toBe('v2 edited and longer');
    rmSync(join(e.claude, 'two'), { recursive: true });           // removed
    expect(((await api(list)) as any).skills.map((s: any) => s.name)).toEqual(['one']);
  });

  test('an edit that keeps the byte size is still seen, because the mtime is part of the cache key', async () => {
    const dir = skill(e.claude, 'same', { description: 'aaaa' });
    const before = ((await api(list)) as any).skills[0];
    writeFileSync(join(dir, 'SKILL.md'), readFileSync(join(dir, 'SKILL.md'), 'utf8').replace('aaaa', 'bbbb'));
    utimesSync(join(dir, 'SKILL.md'), new Date(), new Date(Date.now() + 5000));
    const after = ((await api(list)) as any).skills[0];
    expect(after.description).toBe('bbbb');
    expect(after.skill_md.sha256).not.toBe(before.skill_md.sha256);
  });

  test('source_id narrows the list; an unknown source is a 404', async () => {
    skill(e.claude, 'c1'); skill(e.store, 's1');
    expect(((await api(list, { source_id: 'store' })) as any).skills.map((s: any) => s.name)).toEqual(['s1']);
    expect(await api(list, { source_id: 'nope' })).toMatchObject({ ok: false, status: 404 });
  });
});
