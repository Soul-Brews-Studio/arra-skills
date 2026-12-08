import { beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, readFileSync, readdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { add, file, get, list, remove } from '../index.ts';
import { api, freshEnv, mcp, skill, type Env } from './helpers.ts';

let e: Env;
beforeEach(() => { e = freshEnv(); });
const good = { name: 'my-skill', description: 'Does: a thing "quoted"', body: '# My skill\n\nSteps.\n', files: { 'refs/a.md': 'ref' } };

describe('add (inline)', () => {
  test('writes <store>/<name>/SKILL.md with frontmatter and the extra files, and it lists at once', async () => {
    const r: any = await api(add, {}, good);
    expect(r).toMatchObject({ added: 'my-skill', source: 'store', path: join(e.store, 'my-skill') });
    expect(readFileSync(join(e.store, 'my-skill', 'SKILL.md'), 'utf8')).toBe('---\nname: my-skill\ndescription: "Does: a thing \\"quoted\\""\n---\n\n# My skill\n\nSteps.\n');
    expect(readFileSync(join(e.store, 'my-skill', 'refs', 'a.md'), 'utf8')).toBe('ref');
    const l: any = await api(list);
    expect(l.skills[0]).toMatchObject({ name: 'my-skill', source: 'store', description: 'Does: a thing "quoted"', files: ['SKILL.md', 'refs/a.md'] });
    expect(l.skills[0].warnings).toBeUndefined();   // the frontmatter add wrote is strict YAML
  });

  test('works over MCP too (arguments arrive in body)', async () => {
    expect(await mcp(add, { action: 'add', ...good })).toMatchObject({ added: 'my-skill' });
  });

  test('refuses bad names, a missing description, escaping extra files and SKILL.md in files', async () => {
    const bad = async (patch: object) => (await api(add, {}, { ...good, ...patch })) as any;
    for (const name of ['../x', 'Upper', '-lead', 'has space', 'a/b', '', 'x'.repeat(65)]) expect(await bad({ name })).toMatchObject({ ok: false, status: 400 });
    expect(await bad({ description: '  ' })).toMatchObject({ ok: false, status: 400 });
    expect(await bad({ description: undefined })).toMatchObject({ ok: false, status: 400 });
    expect(await bad({ files: { '../escape.txt': 'x' } })).toMatchObject({ ok: false, status: 400 });
    expect(await bad({ files: { '/abs.txt': 'x' } })).toMatchObject({ ok: false, status: 400 });
    expect(await bad({ files: { 'SKILL.md': 'x' } })).toMatchObject({ ok: false, status: 400 });
    expect(existsSync(e.store) ? readdirSync(e.store) : []).toEqual([]);   // nothing half-written is left behind
  });

  test('refuses a name that exists in any source; overwrite never reaches a read-only source', async () => {
    skill(e.claude, 'taken');
    const r: any = await api(add, {}, { ...good, name: 'taken' });
    expect(r).toMatchObject({ ok: false, status: 409 });
    expect(r.error).toMatch(/source "claude" \(read-only\)/);
    expect(await api(add, {}, { ...good, name: 'taken', overwrite: true })).toMatchObject({ ok: false, status: 409 });
    expect(readFileSync(join(e.claude, 'taken', 'SKILL.md'), 'utf8')).toContain('Does taken things');   // untouched
  });

  test('a name in the store needs overwrite:true, which moves the old one to tombstones first', async () => {
    await api(add, {}, good);
    expect(await api(add, {}, good)).toMatchObject({ ok: false, status: 409 });
    const r: any = await api(add, {}, { ...good, description: 'second version', overwrite: true });
    expect(r.replaced_to).toMatch(/tombstones\/my-skill-\d{8}-\d{6}$/);
    expect(readFileSync(join(r.replaced_to, 'SKILL.md'), 'utf8')).toContain('Does: a thing');
    expect(((await api(get, { skill: 'my-skill' })) as any).description).toBe('second version');
  });

  test('an added skill is read back through get and file', async () => {
    await api(add, {}, good);
    expect(((await api(file, { skill: 'my-skill', path: 'refs/a.md' })) as any).content).toBe('ref');
    expect(((await api(get, { skill: 'my-skill' })) as any).content).toContain('Steps.');
  });
});

describe('remove', () => {
  test('moves the store skill to <home>/tombstones/<name>-<YYYYMMDD-HHMMSS>/ and returns that path', async () => {
    await api(add, {}, good);
    const r: any = await api(remove, {}, { skill: 'my-skill' });
    expect(r).toMatchObject({ removed: 'my-skill', source: 'store' });
    expect(r.tombstone.startsWith(join(e.home, 'tombstones') + '/my-skill-')).toBe(true);
    expect(r.tombstone).toMatch(/my-skill-\d{8}-\d{6}$/);
    expect(existsSync(join(r.tombstone, 'SKILL.md'))).toBe(true);      // moved, not deleted
    expect(existsSync(join(e.store, 'my-skill'))).toBe(false);
    expect(((await api(list)) as any).count).toBe(0);
  });

  test('two removals in the same second do not collide', async () => {
    await api(add, {}, good); const a: any = await api(remove, {}, { skill: 'my-skill' });
    await api(add, {}, good); const b: any = await api(remove, {}, { skill: 'my-skill' });
    expect(a.tombstone).not.toBe(b.tombstone);
    expect(existsSync(a.tombstone) && existsSync(b.tombstone)).toBe(true);
  });

  test('refuses a skill of a read-only source, naming the source, and touches nothing', async () => {
    skill(e.claude, 'shelf-skill');
    const r: any = await api(remove, {}, { skill: 'shelf-skill' });
    expect([r.ok, r.status]).toEqual([false, 403]);
    expect(r.error).toMatch(/source "claude".*read-only/);
    expect(existsSync(join(e.claude, 'shelf-skill', 'SKILL.md'))).toBe(true);
    expect(existsSync(join(e.home, 'tombstones'))).toBe(false);
  });

  test('refuses a symlinked read-only skill the same way, and a path-like or unknown name', async () => {
    const real = skill(e.outside, 'linked'); symlinkSync(real, join(e.claude, 'linked'));
    expect(await api(remove, {}, { skill: 'linked' })).toMatchObject({ ok: false, status: 403 });
    expect(existsSync(join(real, 'SKILL.md'))).toBe(true);
    expect(await api(remove, {}, { skill: '../claude/linked' })).toMatchObject({ ok: false, status: 400 });
    expect(await api(remove, {}, { skill: 'nonexistent' })).toMatchObject({ ok: false, status: 404 });
  });
});
