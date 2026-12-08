import { beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { file, get, list } from '../index.ts';
import { api, freshEnv, skill, type Env } from './helpers.ts';

let e: Env;
beforeEach(() => { e = freshEnv(); });
const read = (name: string, path: string) => api(file, { skill: name, path }) as Promise<any>;

describe('a symlinked skill dir is normal', () => {
  test('listed, got and file-read through the link', async () => {
    const real = skill(e.outside, 'linked', { description: 'lives elsewhere', files: { 'refs/guide.md': 'guide text' } });
    symlinkSync(real, join(e.claude, 'linked'));
    const l: any = await api(list);
    expect(l.skills.map((s: any) => [s.name, s.files])).toEqual([['linked', ['SKILL.md', 'refs/guide.md']]]);
    expect(((await api(get, { skill: 'linked' })) as any).content).toContain('Body of linked');
    expect((await read('linked', 'refs/guide.md')).content).toBe('guide text');
  });
});

describe('a file that leaves the skill is refused', () => {
  test('a symlinked file pointing outside the skill: 403, and it is not listed', async () => {
    writeFileSync(join(e.outside, 'secret.txt'), 'TOP SECRET');
    const dir = skill(e.claude, 'leaky');
    symlinkSync(join(e.outside, 'secret.txt'), join(dir, 'stolen.txt'));
    const r = await read('leaky', 'stolen.txt');
    expect(r).toMatchObject({ ok: false, status: 403 });
    expect(r.error).toMatch(/outside the skill folder/);
    expect(JSON.stringify(r)).not.toContain('TOP SECRET');
    expect(((await api(list)) as any).skills[0].files).toEqual(['SKILL.md']);
  });

  test('a symlinked FOLDER pointing outside is refused too', async () => {
    mkdirSync(join(e.outside, 'dir')); writeFileSync(join(e.outside, 'dir', 'x.txt'), 'nope');
    const dir = skill(e.claude, 'leaky2');
    symlinkSync(join(e.outside, 'dir'), join(dir, 'link'));
    expect(await read('leaky2', 'link/x.txt')).toMatchObject({ ok: false, status: 403 });
  });

  test('a symlink inside the skill that stays inside works', async () => {
    const dir = skill(e.claude, 'inner', { files: { 'a.txt': 'same file' } });
    symlinkSync(join(dir, 'a.txt'), join(dir, 'b.txt'));
    expect((await read('inner', 'b.txt')).content).toBe('same file');
  });

  test('".." segments and absolute paths are refused before the disk is touched', async () => {
    skill(e.claude, 'plain');
    writeFileSync(join(e.claude, 'sibling.txt'), 'x');
    for (const p of ['../sibling.txt', 'a/../../sibling.txt', '..\\sibling.txt', join(e.claude, 'sibling.txt'), '/etc/passwd', 'C:\\x']) {
      const r = await read('plain', p);
      expect([r.ok, r.status]).toEqual([false, 400]);
    }
  });

  test('a skill name is looked up, never joined into a path', async () => {
    skill(e.claude, 'plain');
    expect(await api(get, { skill: '../outside' })).toMatchObject({ ok: false, status: 404 });
    expect(await read('../claude/plain', 'SKILL.md')).toMatchObject({ ok: false, status: 404 });
  });

  test('a SKILL.md that is a symlink out of its folder is listed with a warning but get refuses it', async () => {
    writeFileSync(join(e.outside, 'SKILL.md'), '---\nname: shared\ndescription: shared text\n---\nhi');
    mkdirSync(join(e.claude, 'shared'));
    symlinkSync(join(e.outside, 'SKILL.md'), join(e.claude, 'shared', 'SKILL.md'));
    const s = ((await api(list)) as any).skills[0];
    expect(s.warnings.join(' ')).toMatch(/leaves the skill folder/);
    expect(await api(get, { skill: 'shared' })).toMatchObject({ ok: false, status: 403 });
  });
});

describe('what is not served', () => {
  test('junk files are not readable either', async () => {
    skill(e.claude, 'j', { files: { '.env': 'KEY=1', '__pycache__/m.pyc': 'x', 'a.pyc': 'x' } });
    for (const p of ['.env', '__pycache__/m.pyc', 'a.pyc']) expect(await read('j', p)).toMatchObject({ ok: false, status: 404 });
  });

  test('a binary file is refused with a clear message, and its text never appears', async () => {
    skill(e.claude, 'bin', { files: {} });
    writeFileSync(join(e.claude, 'bin', 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 1, 2]));
    const r = await read('bin', 'logo.png');
    expect([r.ok, r.status]).toEqual([false, 415]);
    expect(r.error).toMatch(/binary/);
  });

  test('a file over 1 MB is refused (413) and one at the cap is served', async () => {
    skill(e.claude, 'big');
    writeFileSync(join(e.claude, 'big', 'huge.txt'), 'a'.repeat(1024 * 1024 + 1));
    writeFileSync(join(e.claude, 'big', 'edge.txt'), 'a'.repeat(1024 * 1024));
    expect(await read('big', 'huge.txt')).toMatchObject({ ok: false, status: 413 });
    expect((await read('big', 'edge.txt')).size).toBe(1024 * 1024);
  });

  test('a directory is not a file', async () => {
    skill(e.claude, 'd', { files: { 'sub/x.md': 'x' } });
    expect(await read('d', 'sub')).toMatchObject({ ok: false, status: 400 });
  });

  test('get lists every file with size and sha256 and gives the SKILL.md text as `content`', async () => {
    skill(e.claude, 'g', { files: { 'a.txt': 'hello' } });
    const r: any = await api(get, { skill: 'g' });
    expect(r.files.map((f: any) => f.path)).toEqual(['SKILL.md', 'a.txt']);
    expect(r.files[1]).toMatchObject({ size: 5, sha256: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824' });
    expect(r.content).toContain('Body of g');
    expect('body' in r || 'output' in r).toBe(false);   // those keys belong to the loader
  });
});
