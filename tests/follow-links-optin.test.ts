// An opted-in root: a symlink whose REAL target is inside it is followed, by get, file and list.
import { beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { file, get, list, sources } from '../index.ts';
import { api, freshEnv, linkedSkillMd, optIn, skill, type Env } from './helpers.ts';

let e: Env;
beforeEach(() => { e = freshEnv(); });

describe('follow_links_into allows what is inside the root', () => {
  test('a SKILL.md symlink into the opted-in root: get and file read it, list has no warning and shows SKILL.md', async () => {
    linkedSkillMd(e.claude, e.outside, 'shared');
    optIn(e, [e.outside]);
    const s = ((await api(list)) as any).skills[0];
    expect(s.warnings).toBeUndefined();
    expect(s.files).toEqual(['SKILL.md']);
    const g: any = await api(get, { skill: 'shared' });
    expect(g.content).toContain('shared body');
    expect(g.files.map((f: any) => f.path)).toEqual(['SKILL.md']);
    expect(((await api(file, { skill: 'shared', path: 'SKILL.md' })) as any).content).toContain('shared body');
  });

  test('a supporting file symlink into the root is read and listed', async () => {
    writeFileSync(join(e.outside, 'notes.txt'), 'inside the allowed root');
    const dir = skill(e.claude, 'plain');
    symlinkSync(join(e.outside, 'notes.txt'), join(dir, 'notes.txt'));
    optIn(e, [e.outside]);
    expect(((await api(file, { skill: 'plain', path: 'notes.txt' })) as any).content).toBe('inside the allowed root');
    expect(((await api(list)) as any).skills[0].files).toEqual(['SKILL.md', 'notes.txt']);
  });

  test('a symlinked FOLDER into the root is readable file by file; a root below it is a root too (nested target)', async () => {
    mkdirSync(join(e.outside, 'deep', 'refs'), { recursive: true });
    writeFileSync(join(e.outside, 'deep', 'refs', 'a.md'), 'deep text');
    const dir = skill(e.claude, 'plain');
    symlinkSync(join(e.outside, 'deep'), join(dir, 'link'));
    optIn(e, [e.outside]);
    expect(((await api(file, { skill: 'plain', path: 'link/refs/a.md' })) as any).content).toBe('deep text');
  });

  test('the root may be written through a symlink, and `sources` shows it', async () => {
    linkedSkillMd(e.claude, e.outside, 'shared');
    symlinkSync(e.outside, join(e.root, 'alias'));        // the root given as a symlink to the folder
    optIn(e, [join(e.root, 'alias')]);
    expect(((await api(get, { skill: 'shared' })) as any).content).toContain('shared body');
    const claude = ((await api(sources)) as any).sources.find((s: any) => s.id === 'claude');
    expect(claude.follow_links_into).toEqual([join(e.root, 'alias')]);
  });
});
