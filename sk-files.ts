// sk-files.ts: what counts as a skill file, and the only way to read one. A skill dir may itself be a symlink (66 of
// 493 on the real shelf, all normal): its real path is the root. A FILE is refused when its real path leaves that
// root; `..` segments and absolute paths are refused before the disk is touched.
import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, parse, sep } from 'node:path';

export const MAX_FILE = 1024 * 1024;
const JUNK_DIRS = new Set(['__pycache__', 'node_modules']);

export class SkillError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Dotfiles, __pycache__, node_modules and *.pyc are not part of a skill: not listed, not readable. */
export const isJunk = (name: string) => name.startsWith('.') || JUNK_DIRS.has(name) || name.endsWith('.pyc');

export const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');

/** `real` is `root` or lies under it: a path boundary, so "/root-evil" is not inside "/root". */
export const isInside = (real: string, root: string) => real === root || real.startsWith(root.endsWith(sep) ? root : root + sep);

/** The opted-in roots as real paths (a root that does not exist, or cannot be resolved, allows nothing). */
export function realRoots(roots: readonly string[] = []): string[] {
  const out: string[] = [];
  for (const r of roots) {
    try { const real = realpathSync(r); if (real !== parse(real).root) out.push(real); } catch { /* missing root: nothing to follow into */ }
  }
  return out;
}

/** True when `real` is inside the skill's own root or inside one of the opted-in roots. */
export const allowed = (real: string, root: string, follow: readonly string[]) => isInside(real, root) || follow.some((r) => isInside(real, r));

/** A path inside a skill, as written by a caller. Returns its segments or throws a 400 SkillError. */
export function cleanRel(rel: unknown): string[] {
  if (typeof rel !== 'string' || !rel.trim()) throw new SkillError(400, 'path is required (a file inside the skill, e.g. SKILL.md)');
  if (rel.includes('\0')) throw new SkillError(400, 'path contains a NUL byte');
  if (rel.startsWith('/') || rel.startsWith('\\') || /^[A-Za-z]:/.test(rel)) throw new SkillError(400, `absolute paths are refused: ${rel}`);
  const parts = rel.split(/[\\/]+/).filter((p) => p && p !== '.');
  if (!parts.length) throw new SkillError(400, 'path is empty');
  if (parts.includes('..')) throw new SkillError(400, `".." segments are refused: ${rel}`);
  const junk = parts.find(isJunk);
  if (junk) throw new SkillError(404, `${junk} is not part of a skill (dotfiles, __pycache__, *.pyc, node_modules are skipped)`);
  return parts;
}

/** The real path of `rel` under the skill dir `dir`, guaranteed to be a regular file inside the skill's real root. */
export function resolveInside(dir: string, rel: unknown, follow: readonly string[] = []): { real: string; rel: string; size: number } {
  const parts = cleanRel(rel);
  let root: string;
  try { root = realpathSync(dir); } catch { throw new SkillError(404, `skill folder is gone: ${dir}`); }
  let real: string;
  try { real = realpathSync(join(root, ...parts)); } catch { throw new SkillError(404, `no such file in the skill: ${parts.join('/')}`); }
  if (!allowed(real, root, realRoots(follow))) {
    throw new SkillError(403, `refused: ${parts.join('/')} resolves outside the skill folder (to follow links into a folder, list it in follow_links_into for this skill's source in sources.json)`);
  }
  const st = statSync(real);
  if (!st.isFile()) throw new SkillError(400, `${parts.join('/')} is not a regular file`);
  return { real, rel: parts.join('/'), size: st.size };
}

/** Bytes of a file as UTF-8 text, or a SkillError: over the cap (413) or binary (415). */
export function readText(real: string, size: number, label: string): { text: string; sha256: string } {
  if (size > MAX_FILE) throw new SkillError(413, `${label} is ${size} bytes, over the ${MAX_FILE} byte cap for reading`);
  const bytes = readFileSync(real);
  if (bytes.subarray(0, 8192).includes(0)) throw new SkillError(415, `${label} is a binary file (NUL bytes): only text files can be read`);
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw new SkillError(415, `${label} is not valid UTF-8 text: only text files can be read`); }
  return { text, sha256: sha256(bytes) };
}

/** Every file of a skill, SKILL.md first, then the rest sorted. Symlinks that leave the root, and junk, are left out;
 *  a symlinked folder inside the skill is not followed. `hash` adds size + sha256 per file (what `get` returns). */
export interface FileEntry { path: string; size?: number; sha256?: string }
export function listFiles(dir: string, hash = false, limit = 2000, follow: readonly string[] = []): FileEntry[] {
  let root: string;
  try { root = realpathSync(dir); } catch { return []; }
  const roots = realRoots(follow);
  const out: FileEntry[] = [];
  const walk = (abs: string, rel: string) => {
    let entries;
    try { entries = readdirSync(abs, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (isJunk(e.name) || out.length >= limit) continue;
      const path = rel ? `${rel}/${e.name}` : e.name;
      const full = join(abs, e.name);
      if (e.isDirectory()) { walk(full, path); continue; }
      let isFile = e.isFile();
      if (e.isSymbolicLink()) {
        try {
          const real = realpathSync(full);
          if (!allowed(real, root, roots)) continue;
          if (lstatSync(full).isDirectory() || !statSync(real).isFile()) continue;
          isFile = true;
        } catch { continue; }
      }
      if (!isFile) continue;
      if (!hash) { out.push({ path }); continue; }
      try {
        const bytes = readFileSync(full);
        out.push({ path, size: bytes.length, sha256: sha256(bytes) });
      } catch { /* unreadable: leave it out */ }
    }
  };
  walk(root, '');
  return out.sort((a, b) => (a.path === 'SKILL.md' ? -1 : b.path === 'SKILL.md' ? 1 : a.path < b.path ? -1 : 1));
}
