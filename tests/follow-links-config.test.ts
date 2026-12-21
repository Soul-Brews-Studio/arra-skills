// follow_links_into in sources.json: parsed strictly, and kept when add/remove rewrite the file.
import { beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { sources } from '../index.ts';
import { loadSources } from '../sk-config.ts';
import { api, freshEnv, optIn, type Env } from './helpers.ts';

let e: Env;
beforeEach(() => { e = freshEnv(); });
const claude = () => loadSources().find((s) => s.id === 'claude')!;

describe('parsing', () => {
  test('absolute roots are kept (~ expanded, duplicates and ".." resolved); relative, empty, non-string and "/" are dropped', () => {
    optIn(e, ['/a/b/../c', '/a/c', '~/skills-share', 'rel/x', '', 7, null, '/']);
    expect(claude().follow_links_into).toEqual(['/a/c', join(homedir(), 'skills-share')]);
  });

  test('no field, or nothing valid in it: the source has no follow_links_into at all', () => {
    expect('follow_links_into' in claude()).toBe(false);
    optIn(e, ['/']);
    expect('follow_links_into' in claude()).toBe(false);
  });
});

describe('the registry rewrites keep the opt-in', () => {
  test('sources add and remove (which rewrite sources.json) leave follow_links_into as written', async () => {
    optIn(e, [e.outside]);
    const extra = join(e.root, 'extra'); mkdirSync(join(extra, 'x'), { recursive: true });
    writeFileSync(join(extra, 'x', 'SKILL.md'), '---\nname: x\ndescription: d\n---\n');
    await api(sources, {}, { op: 'add', path: extra, source_id: 'extra' });
    expect(claude().follow_links_into).toEqual([e.outside]);
    expect(JSON.parse(readFileSync(join(e.home, 'sources.json'), 'utf8')).sources.find((s: any) => s.id === 'claude').follow_links_into).toEqual([e.outside]);
    await api(sources, {}, { op: 'remove', source_id: 'extra' });
    expect(claude().follow_links_into).toEqual([e.outside]);
  });

  test('add can not set it: the policy is a file the owner edits, never a tool argument', async () => {
    const extra = join(e.root, 'extra'); mkdirSync(join(extra, 'x'), { recursive: true });
    writeFileSync(join(extra, 'x', 'SKILL.md'), '---\nname: x\ndescription: d\n---\n');
    await api(sources, {}, { op: 'add', path: extra, source_id: 'extra', follow_links_into: ['/etc'] });
    expect(loadSources().find((s) => s.id === 'extra')!.follow_links_into).toBeUndefined();
  });
});
