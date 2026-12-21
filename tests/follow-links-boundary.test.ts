// The root is compared on a path boundary: "/root-evil" is not inside "/root".
import { beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { get } from '../index.ts';
import { isInside } from '../sk-files.ts';
import { api, freshEnv, linkedSkillMd, optIn, type Env } from './helpers.ts';

let e: Env;
beforeEach(() => { e = freshEnv(); });

describe('path boundary', () => {
  test('isInside: the root itself and its children, never a sibling that shares a prefix', () => {
    expect(isInside('/root', '/root')).toBe(true);
    expect(isInside('/root/a/b', '/root')).toBe(true);
    expect(isInside('/root-evil', '/root')).toBe(false);
    expect(isInside('/root-evil/a', '/root')).toBe(false);
    expect(isInside('/roo', '/root')).toBe(false);
  });

  test('a target in <root>-evil is refused when only <root> is opted in, and one in <root>/sub is followed', async () => {
    const root = join(e.root, 'root'), evil = join(e.root, 'root-evil');
    mkdirSync(root); mkdirSync(evil);
    linkedSkillMd(e.claude, evil, 'sneaky');
    linkedSkillMd(e.claude, join(root, 'sub'), 'fine');
    optIn(e, [root]);
    expect(await api(get, { skill: 'sneaky' })).toMatchObject({ ok: false, status: 403 });
    expect(((await api(get, { skill: 'fine' })) as any).content).toContain('shared body');
  });
});
