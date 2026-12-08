// What the arra loader (src/plugins/unified-loader.ts) does with this plugin: every handler plugin.json names must be
// an export of index.ts, a route goes through query/body and an MCP call through body, and a failure is { ok:false, status, error }.
import { beforeEach, describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import * as plugin from '../index.ts';
import { api, freshEnv, mcp, skill, type Env } from './helpers.ts';

const root = join(import.meta.dir, '..');
const manifest = JSON.parse(readFileSync(join(root, 'plugin.json'), 'utf8'));
let e: Env;
beforeEach(() => { e = freshEnv(); });

describe('plugin.json against index.ts', () => {
  test('every handler named by an apiRoute or mcpTool is an exported function', () => {
    const handlers = [...manifest.apiRoutes.map((r: any) => r.handler), ...manifest.mcpTools.map((t: any) => t.handler)];
    expect(handlers.length).toBe(8);
    for (const h of handlers) expect(typeof (plugin as any)[h]).toBe('function');
  });

  test('routes: list/search/get/file are GET, add/remove are POST only (a link can never change the shelf), sources GET+POST, all under /api/plugins/skills/', () => {
    const by = Object.fromEntries(manifest.apiRoutes.map((r: any) => [r.path.split('/').pop(), r.methods]));
    expect(by).toEqual({ list: ['GET'], search: ['GET'], get: ['GET'], file: ['GET'], add: ['POST'], remove: ['POST'], sources: ['GET', 'POST'] });
    for (const r of manifest.apiRoutes) expect(r.path.startsWith('/api/plugins/skills/')).toBe(true);
  });

  test('one MCP tool, oracle_skills, with the six actions and every input field', () => {
    expect(manifest.mcpTools.map((t: any) => t.name)).toEqual(['oracle_skills']);
    const p = manifest.mcpTools[0].inputSchema.properties;
    expect(p.action.enum).toEqual(['list', 'search', 'get', 'add', 'remove', 'sources']);
    for (const f of ['q', 'k', 'skill', 'path', 'name', 'description', 'body', 'files', 'from_path', 'source_id', 'op']) expect(p[f]).toBeDefined();
  });

  test('page, ui files and menu are what the Studio side expects, and every named module exists', () => {
    expect(manifest.pages).toEqual([{ path: '/map?view=skills', mjs: 'skills.mjs' }]);
    expect(manifest.menu).toEqual([{ section: 'workspace', label: 'Skills', path: '/map?view=skills' }]);
    const files = readdirSync(root);
    for (const f of [manifest.pages[0].mjs, ...manifest.ui]) expect(files).toContain(f);
  });
});

describe('handlers as the loader calls them', () => {
  test('MCP: oracle_skills dispatches on action and reads its arguments from body', async () => {
    skill(e.claude, 'found-me', { description: 'findable thing' });
    expect(((await mcp(plugin.skills, { action: 'list' })) as any).count).toBe(1);
    expect(((await mcp(plugin.skills, { action: 'search', q: 'findable' })) as any).results[0].name).toBe('found-me');
    expect(((await mcp(plugin.skills, { action: 'get', skill: 'found-me' })) as any).content).toContain('Body of found-me');
    expect(((await mcp(plugin.skills, { action: 'get', skill: 'found-me', path: 'SKILL.md' })) as any).path).toBe('SKILL.md');
    expect(((await mcp(plugin.skills, { action: 'sources' })) as any).sources.length).toBe(2);
  });

  test('MCP: an unknown action and an inner failure are { ok:false, status, error }', async () => {
    expect(await mcp(plugin.skills, { action: 'dance' })).toMatchObject({ ok: false, status: 400 });
    expect(await mcp(plugin.skills, {})).toMatchObject({ ok: false, status: 400 });
    expect(await mcp(plugin.skills, { action: 'get', skill: 'missing' })).toMatchObject({ ok: false, status: 404 });
  });

  test('HTTP GET add and remove read the query; POST reads the body', async () => {
    await api(plugin.add, { name: 'via-get', description: 'made by GET' });
    expect(((await api(plugin.get, { skill: 'via-get' })) as any).description).toBe('made by GET');
    expect(await api(plugin.remove, { skill: 'via-get' })).toMatchObject({ removed: 'via-get' });
    await api(plugin.add, {}, { name: 'via-post', description: 'made by POST' });
    expect(((await api(plugin.list)) as any).skills.map((s: any) => s.name)).toEqual(['via-post']);
  });

  test('no result uses the loader-owned keys body/output, and success never carries ok:false', async () => {
    skill(e.claude, 'k');
    for (const r of [await api(plugin.list), await api(plugin.search, { q: 'k' }), await api(plugin.get, { skill: 'k' }), await api(plugin.file, { skill: 'k', path: 'SKILL.md' }), await api(plugin.sources)] as any[]) {
      expect(r.ok).not.toBe(false);
      expect('body' in r || 'output' in r).toBe(false);
    }
  });
});
