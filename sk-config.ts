// sk-config.ts: where the shelf lives. Files are the ground truth: ~/.arra/skills/sources.json lists the shelves,
// ~/.arra/skills/store/ is the one writable shelf, ~/.arra/skills/tombstones/ holds what `remove` moved away.
// Env is read on every call (never at import) so a test, or a changed env, takes effect without a restart.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export interface Source { id: string; path: string; writable: boolean }

export const SOURCE_ID = /^[a-z0-9][a-z0-9_-]{0,31}$/;
export const STORE_ID = 'store';

export const skillsHome = () => resolve(process.env.ARRA_SKILLS_HOME || join(homedir(), '.arra', 'skills'));
export const claudeDir = () => resolve(process.env.ARRA_SKILLS_CLAUDE_DIR || join(homedir(), '.claude', 'skills'));
export const storeDir = () => join(skillsHome(), 'store');
export const tombstoneDir = () => join(skillsHome(), 'tombstones');
export const sourcesFile = () => join(skillsHome(), 'sources.json');

/** `~/x` -> absolute. Anything else is returned as given (the caller checks it is absolute). */
export const expandHome = (p: string) => (p === '~' ? homedir() : p.startsWith('~/') ? join(homedir(), p.slice(2)) : p);

export function defaultSources(): Source[] {
  return [
    { id: STORE_ID, path: storeDir(), writable: true },
    { id: 'claude', path: claudeDir(), writable: false },
  ];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The registered shelves, in priority order (first wins a name clash). No file: the defaults. A file without `store`
 *  gets it prepended: the store always exists and always comes first unless the file puts it elsewhere. */
export function loadSources(): Source[] {
  const file = sourcesFile();
  if (!existsSync(file)) return defaultSources();
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(file, 'utf8')); } catch { return defaultSources(); }
  const list = Array.isArray(raw) ? raw : isRecord(raw) && Array.isArray(raw.sources) ? raw.sources : [];
  const out: Source[] = [];
  for (const item of list) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.path !== 'string') continue;
    if (!SOURCE_ID.test(item.id) || out.some((s) => s.id === item.id)) continue;
    // `writable` is honoured for the store only: every other shelf is read-only by design.
    out.push({ id: item.id, path: resolve(expandHome(item.path)), writable: item.id === STORE_ID });
  }
  if (!out.some((s) => s.id === STORE_ID)) out.unshift(defaultSources()[0]);
  return out;
}

/** Write sources.json atomically (temp file + rename), creating the home on first use. */
export function saveSources(sources: Source[]): void {
  mkdirSync(skillsHome(), { recursive: true });
  const tmp = `${sourcesFile()}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify({ sources }, null, 2) + '\n');
  renameSync(tmp, sourcesFile());
}
