import { beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { list } from '../index.ts';
import { parseSkillMd } from '../sk-frontmatter.ts';
import { api, freshEnv, skill, type Env } from './helpers.ts';

let e: Env;
beforeEach(() => { e = freshEnv(); });
const only = async (): Promise<any> => ((await api(list)) as any).skills[0];

describe('bad frontmatter is a warning, not an exclusion', () => {
  test('no name: warns and uses the folder name', async () => {
    skill(e.claude, 'folder-name', { fm: 'description: has one\n' });
    const s = await only();
    expect(s.name).toBe('folder-name');
    expect(s.warnings.join(' ')).toMatch(/no name; using the folder name "folder-name"/);
  });

  test('a name that differs from the folder: warns and the folder name wins', async () => {
    skill(e.claude, 'the-folder', { fm: 'name: something-else\ndescription: d\n' });
    const s = await only();
    expect(s.name).toBe('the-folder');
    expect(s.warnings.join(' ')).toMatch(/"something-else" differs from the folder "the-folder"/);
  });

  test('no description: the first paragraph after the headings stands in, with a warning', async () => {
    skill(e.claude, 'nodesc', { fm: 'name: nodesc\n', body: '# Title\n\nThis is the first real paragraph\nacross two lines.\n\nSecond paragraph.\n' });
    const s = await only();
    expect(s.description).toBe('This is the first real paragraph across two lines.');
    expect(s.warnings.join(' ')).toMatch(/no description in frontmatter/);
  });

  test('no frontmatter at all: still listed, folder name and first paragraph', async () => {
    mkdirSync(join(e.claude, 'plain'));
    writeFileSync(join(e.claude, 'plain', 'SKILL.md'), '# Plain\n\nJust text, no frontmatter.\n');
    const s = await only();
    expect(s).toMatchObject({ name: 'plain', description: 'Just text, no frontmatter.' });
    expect(s.warnings.length).toBe(2);
  });

  test('YAML that is not strict (an unquoted ": " in the description) is read line by line, not dropped', async () => {
    skill(e.claude, 'loose', { fm: 'name: loose\ndescription: Use when "x": do y\ncreated_at: 2026-09-18\n' });
    const s = await only();
    expect(s.description).toBe('Use when "x": do y');
    expect(s.warnings.join(' ')).toMatch(/not strict YAML/);
  });

  test('a well-formed skill has no warnings', async () => {
    skill(e.claude, 'fine', { description: 'All good' });
    expect((await only()).warnings).toBeUndefined();
  });
});

describe('parseSkillMd', () => {
  test('folded and quoted values', () => {
    const p = parseSkillMd('---\nname: a\ndescription: >\n  one\n  two\nother: "q: r"\n---\nbody\n');
    expect(p.meta).toEqual({ name: 'a', description: 'one two\n', other: 'q: r' });
    expect(p.body).toBe('body\n');
  });
  test('the line reader folds ">" blocks and unquotes', () => {
    const p = parseSkillMd('---\nname: a\ndescription: >\n  one\n  two\nbad: x: y\nq: "a: b"\n---\nb');
    expect(p.yaml).toBe('fallback');
    expect(p.meta).toMatchObject({ name: 'a', description: 'one two', bad: 'x: y', q: 'a: b' });
  });
  test('an unterminated block is not frontmatter', () => {
    expect(parseSkillMd('---\nname: a\nno end').yaml).toBe('none');
  });
});
