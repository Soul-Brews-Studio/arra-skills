// sk-shelf.ts: read the shelves live. Each call lists the source dirs and stats every SKILL.md; a file is parsed again
// only when its path, mtime or size changed, so a new or edited skill shows on the next call and an idle shelf is cheap.
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { loadSources, sourcesFile, type Source } from './sk-config.ts';
import { SkillError, allowed, listFiles, readText, realRoots, resolveInside, sha256 } from './sk-files.ts';
import { firstParagraph, parseSkillMd } from './sk-frontmatter.ts';

export interface Entry {
  mtimeMs: number; size: number; sha256: string; body: string; description: string;
  meta: Record<string, unknown>; warnings: string[]; idx?: unknown;   // idx: the search index, filled by sk-search.ts
}
export interface Skill {
  name: string; source: string; dir: string; description: string; meta: Record<string, unknown>;
  warnings: string[]; skill_md: { size: number; sha256: string }; entry: Entry;
  follow: string[];   // the source's follow_links_into roots: where a symlink of this skill may point (default none)
}
export interface Shadow { name: string; source: string; dir: string; shadowed_by: string }
export interface Shelf { sources: Source[]; skills: Skill[]; shadowed: Shadow[]; missing: string[] }

const cache = new Map<string, Entry>();

function parseEntry(path: string, folder: string, st: { mtimeMs: number; size: number }): Entry {
  const text = readFileSync(path, 'utf8');
  const { meta, body, yaml } = parseSkillMd(text);
  const warnings: string[] = [];
  const { name, description, ...rest } = meta;
  if (yaml === 'fallback') warnings.push('frontmatter is not strict YAML; read line by line');
  if (name === undefined || name === null || String(name).trim() === '') warnings.push(`frontmatter has no name; using the folder name "${folder}"`);
  else if (String(name).trim() !== folder) warnings.push(`frontmatter name "${String(name).trim()}" differs from the folder "${folder}"; using the folder name`);
  let desc = description === undefined || description === null ? '' : String(description).trim();
  if (!desc) { desc = firstParagraph(body); warnings.push('no description in frontmatter; used the first paragraph'); }
  return { mtimeMs: st.mtimeMs, size: st.size, sha256: sha256(text), body, description: desc, meta: rest, warnings };
}

/** A SKILL.md that is itself a symlink out of its folder is listed (its text names the skill). Unless its real target is
 *  inside an opted-in root, get/file refuse it, and the warning says why and how to allow it. */
function withEscape(warnings: string[], src: Source, dir: string, md: string): string[] {
  try {
    if (!lstatSync(md).isSymbolicLink()) return warnings;
    const root = realpathSync(dir), real = realpathSync(md);
    if (allowed(real, root, realRoots(src.follow_links_into))) return warnings;
    return [...warnings, `SKILL.md is a symlink that leaves the skill folder (to ${real}); get and file refuse to read it. To allow it, add the folder that holds the target to "follow_links_into" of source "${src.id}" in ${sourcesFile()}`];
  } catch { return warnings; }
}

/** Walk every source in priority order. The first source to hold a name wins; later holders go to `shadowed`. */
export function scan(sources: Source[] = loadSources()): Shelf {
  const skills: Skill[] = [], shadowed: Shadow[] = [], missing: string[] = [], seen = new Set<string>();
  const byName = new Map<string, Skill>();
  for (const src of sources) {
    if (!existsSync(src.path)) { missing.push(src.id); continue; }
    let entries;
    try { entries = readdirSync(src.path, { withFileTypes: true }); } catch { missing.push(src.id); continue; }
    entries.sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const e of entries) {
      if (e.name.startsWith('.') || !(e.isDirectory() || e.isSymbolicLink())) continue;
      const dir = join(src.path, e.name), md = join(dir, 'SKILL.md');
      let st;
      try { st = statSync(md); } catch { continue; }
      if (!st.isFile()) continue;
      seen.add(md);
      let entry = cache.get(md);
      if (!entry || entry.mtimeMs !== st.mtimeMs || entry.size !== st.size) {
        try { entry = parseEntry(md, e.name, st); } catch { continue; }
        cache.set(md, entry);
      }
      const prior = byName.get(e.name);
      if (prior) { shadowed.push({ name: e.name, source: src.id, dir, shadowed_by: prior.source }); continue; }
      const skill: Skill = { name: e.name, source: src.id, dir, description: entry.description, meta: entry.meta, warnings: withEscape(entry.warnings, src, dir, md), skill_md: { size: entry.size, sha256: entry.sha256 }, entry, follow: src.follow_links_into ?? [] };
      byName.set(e.name, skill); skills.push(skill);
    }
  }
  for (const k of cache.keys()) if (!seen.has(k)) cache.delete(k);
  return { sources, skills, shadowed, missing };
}

/** The public face of a skill: no entry internals, no body text. */
export function view(s: Skill, files?: unknown) {
  return {
    name: s.name, source: s.source, path: s.dir, description: s.description,
    ...(Object.keys(s.meta).length ? { meta: s.meta } : {}),
    ...(s.warnings.length ? { warnings: s.warnings } : {}),
    skill_md: s.skill_md, ...(files ? { files } : {}),
  };
}

export function listSkills(sourceId?: string) {
  const shelf = scan();
  if (sourceId && !shelf.sources.some((s) => s.id === sourceId)) throw new SkillError(404, `no source "${sourceId}" (have: ${shelf.sources.map((s) => s.id).join(', ')})`);
  const skills = shelf.skills.filter((s) => !sourceId || s.source === sourceId);
  return {
    count: skills.length,
    sources: shelf.sources.map((s) => ({ ...s, skills: shelf.skills.filter((k) => k.source === s.id).length })),
    ...(shelf.missing.length ? { missing_sources: shelf.missing } : {}),
    shadowed: shelf.shadowed.filter((d) => !sourceId || d.source === sourceId),
    skills: skills.map((s) => view(s, listFiles(s.dir, false, undefined, s.follow).map((f) => f.path))),
  };
}

export function findSkill(name: unknown, shelf = scan()): Skill {
  const n = typeof name === 'string' ? name.trim() : '';
  if (!n) throw new SkillError(400, 'skill is required (the folder name of the skill)');
  const hit = shelf.skills.find((s) => s.name === n);
  if (hit) return hit;
  const near = shelf.skills.filter((s) => s.name.includes(n.toLowerCase())).slice(0, 5).map((s) => s.name);
  throw new SkillError(404, `no skill named "${n}"${near.length ? ` (did you mean: ${near.join(', ')})` : ''}`);
}

export function getSkill(name: unknown) {
  const shelf = scan(), skill = findSkill(name, shelf);
  const f = resolveInside(skill.dir, 'SKILL.md', skill.follow);
  const { text } = readText(f.real, f.size, 'SKILL.md');
  return {
    ...view(skill, listFiles(skill.dir, true, undefined, skill.follow)), content: text,
    shadowed: shelf.shadowed.filter((d) => d.name === skill.name),
  };
}

export function readSkillFile(name: unknown, rel: unknown) {
  const skill = findSkill(name);
  const f = resolveInside(skill.dir, rel, skill.follow);
  const { text, sha256: hash } = readText(f.real, f.size, f.rel);
  return { skill: skill.name, source: skill.source, path: f.rel, size: f.size, sha256: hash, content: text };
}

/** Test hook: forget every parsed file. */
export const clearCache = () => cache.clear();
