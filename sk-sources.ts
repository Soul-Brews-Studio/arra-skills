// sk-sources.ts: the registered shelves. `add` registers an existing folder of skill folders as a new READ-ONLY source;
// `remove` only unregisters it (files are never touched) and cannot remove the store.
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { SOURCE_ID, STORE_ID, expandHome, loadSources, saveSources, sourcesFile } from './sk-config.ts';
import { SkillError } from './sk-files.ts';
import { scan } from './sk-shelf.ts';

const withCounts = () => {
  const shelf = scan();
  return {
    sources: shelf.sources.map((s) => ({ ...s, exists: !shelf.missing.includes(s.id), skills: shelf.skills.filter((k) => k.source === s.id).length })),
    file: sourcesFile(),
  };
};

export function addSource(fromPath: unknown, idIn?: unknown) {
  if (typeof fromPath !== 'string' || !fromPath.trim()) throw new SkillError(400, 'from_path is required: a folder that holds skill folders');
  const given = expandHome(fromPath.trim());
  if (!isAbsolute(given)) throw new SkillError(400, `from_path must be an absolute path (or start with ~/): ${fromPath}`);
  let path: string;
  try { path = realpathSync(resolve(given)); } catch { throw new SkillError(404, `no such folder: ${given}`); }
  if (!statSync(path).isDirectory()) throw new SkillError(400, `not a folder: ${path}`);
  if (existsSync(join(path, 'SKILL.md'))) throw new SkillError(400, `${path} is a skill folder itself (it holds SKILL.md): register the folder that contains skill folders`);
  const sources = loadSources();
  if (sources.some((s) => s.path === path)) throw new SkillError(409, `already registered: ${path} (source "${sources.find((s) => s.path === path)!.id}")`);
  const id = typeof idIn === 'string' && idIn ? idIn : basename(path).toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^[-_]+|[-_]+$/g, '').slice(0, 32);
  if (!SOURCE_ID.test(id)) throw new SkillError(400, `source_id must match ${SOURCE_ID}, got: ${JSON.stringify(id)}`);
  if (sources.some((s) => s.id === id)) throw new SkillError(409, `source id "${id}" is taken: pass source_id to name this one`);
  const found = readdirSync(path, { withFileTypes: true }).filter((e) => !e.name.startsWith('.') && existsSync(join(path, e.name, 'SKILL.md'))).length;
  saveSources([...sources, { id, path, writable: false }]);
  return { added_source: { id, path, writable: false, skills: found }, ...withCounts() };
}

export function removeSource(idIn: unknown) {
  const id = typeof idIn === 'string' ? idIn.trim() : '';
  if (!id) throw new SkillError(400, 'source_id is required');
  if (id === STORE_ID) throw new SkillError(403, 'the store cannot be removed: it is where add writes');
  const sources = loadSources();
  const hit = sources.find((s) => s.id === id);
  if (!hit) throw new SkillError(404, `no source "${id}" (have: ${sources.map((s) => s.id).join(', ')})`);
  saveSources(sources.filter((s) => s.id !== id));
  return { removed_source: id, path: hit.path, note: 'unregistered only: no file was touched', ...withCounts() };
}

export function sourcesOp(op: unknown, input: { from_path?: unknown; path?: unknown; source_id?: unknown }) {
  const o = op === undefined || op === '' ? 'list' : op;
  if (o === 'list') return withCounts();
  if (o === 'add') return addSource(input.from_path ?? input.path, input.source_id);
  if (o === 'remove') return removeSource(input.source_id);
  throw new SkillError(400, `op must be list, add or remove, got: ${JSON.stringify(op)}`);
}
