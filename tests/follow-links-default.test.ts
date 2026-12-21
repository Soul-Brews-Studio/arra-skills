// Default policy: with no opt-in, a symlink that leaves the skill folder is refused, and the warning says why and how to allow it.
import { beforeEach, describe, expect, test } from 'bun:test';
import { symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { file, get, list } from '../index.ts';
import { api, freshEnv, linkedSkillMd, optIn, skill, type Env } from './helpers.ts';

let e: Env;
beforeEach(() => { e = freshEnv(); });

describe('no follow_links_into: the safety rule stands', () => {
  test('a skill whose SKILL.md is a symlink out of its folder: listed with a warning, get and file are 403', async () => {
    linkedSkillMd(e.claude, e.outside, 'shared');
    const s = ((await api(list)) as any).skills[0];
    expect(s.name).toBe('shared');
    expect(s.files).toEqual([]);
    const warning = s.warnings.join(' ');
    expect(warning).toMatch(/leaves the skill folder/);
    expect(warning).toContain('follow_links_into');      // how to allow it
    expect(warning).toContain('"claude"');               // for which source
    expect(warning).toContain(join(e.home, 'sources.json'));   // and where
    const r: any = await api(get, { skill: 'shared' });
    expect(r).toMatchObject({ ok: false, status: 403 });
    expect(r.error).toContain('follow_links_into');
    expect(await api(file, { skill: 'shared', path: 'SKILL.md' })).toMatchObject({ ok: false, status: 403 });
  });

  test('a supporting file that links out is 403 and unlisted, with a sources.json that has no opt-in at all', async () => {
    writeFileSync(join(e.outside, 'notes.txt'), 'OUTSIDE TEXT');
    const dir = skill(e.claude, 'plain');
    symlinkSync(join(e.outside, 'notes.txt'), join(dir, 'notes.txt'));
    const r: any = await api(file, { skill: 'plain', path: 'notes.txt' });
    expect(r).toMatchObject({ ok: false, status: 403 });
    expect(JSON.stringify(r)).not.toContain('OUTSIDE TEXT');
  });

  test('an empty, malformed or relative follow_links_into opts nothing in', async () => {
    for (const bad of [[], 'not-a-list', [42, null, ''], ['relative/dir', '../outside'], ['/']]) {
      e = freshEnv();
      optIn(e, bad);
      linkedSkillMd(e.claude, e.outside, 'shared');
      expect(await api(get, { skill: 'shared' })).toMatchObject({ ok: false, status: 403 });
    }
  });
});
