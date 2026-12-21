// The plugin asks the host for exactly what it uses (read-only vector), and the loader's ctx.host reaches search over HTTP and MCP.
import { beforeEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as plugin from '../index.ts';
import { api, freshEnv, mcp, skill, type Env } from './helpers.ts';
import { fakeHost } from './fake-embedder.ts';

const manifest = JSON.parse(readFileSync(join(import.meta.dir, '..', 'plugin.json'), 'utf8'));
let e: Env;
beforeEach(() => { e = freshEnv(); skill(e.claude, 'cpu-hog', { description: 'Stop a runaway CPU hog' }); });

describe('manifest', () => {
  test('host.needs is ["vector"], with no write permission, and sdk pins the patch that added vector', () => {
    expect(manifest.host).toEqual({ needs: ['vector'] });
    expect(manifest.sdk).toBe('^0.2.2');
  });
});

describe('ctx.host reaches search', () => {
  test('HTTP route and MCP action both blend with vectors when the loader passes host.vector', async () => {
    const h = fakeHost().host;
    expect(((await api(plugin.search, { q: 'processor' }, undefined, h)) as any).results[0].name).toBe('cpu-hog');
    expect(((await mcp(plugin.skills, { action: 'search', q: 'processor' }, h)) as any).mode).toBe('hybrid');
    expect(((await mcp(plugin.skills, { action: 'search', q: 'processor' })) as any)).toMatchObject({ mode: 'lexical', results: [] });
  });
});
