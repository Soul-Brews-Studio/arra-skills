// sk-write.ts: add and remove. Only the store is ever written. `add` builds the skill in a dot-folder and renames it
// into place (a half-written skill is never listed); `remove` and `overwrite` MOVE the old folder into
// <home>/tombstones/<name>-<YYYYMMDD-HHMMSS>/ and never delete anything.
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { STORE_ID, loadSources, storeDir, tombstoneDir } from './sk-config.ts';
import { MAX_FILE, SkillError, cleanRel, listFiles } from './sk-files.ts';
import { scan, view } from './sk-shelf.ts';

export const NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

const pad = (n: number) => String(n).padStart(2, '0');
export const stamp = (d = new Date()) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

/** Move a skill folder into tombstones; the path it now lives at. A clash within the same second gets -2, -3. */
function tombstone(dir: string, name: string): string {
  mkdirSync(tombstoneDir(), { recursive: true });
  let dest = join(tombstoneDir(), `${name}-${stamp()}`), n = 1;
  while (existsSync(dest)) dest = join(tombstoneDir(), `${name}-${stamp()}-${++n}`);
  renameSync(dir, dest);
  return dest;
}

const yamlString = (s: string) => JSON.stringify(s);   // a JSON string is a valid YAML double-quoted scalar

function checkFiles(files: unknown): Array<[string, string]> {
  if (files === undefined || files === null || files === '') return [];
  if (typeof files !== 'object' || Array.isArray(files)) throw new SkillError(400, 'files must be a map of relative path -> text');
  const out: Array<[string, string]> = [];
  for (const [rel, text] of Object.entries(files as Record<string, unknown>)) {
    const parts = cleanRel(rel);
    if (parts.join('/') === 'SKILL.md') throw new SkillError(400, 'files may not contain SKILL.md: it is built from description and body');
    if (typeof text !== 'string') throw new SkillError(400, `files["${rel}"] must be text`);
    if (Buffer.byteLength(text) > MAX_FILE) throw new SkillError(413, `files["${rel}"] is over the ${MAX_FILE} byte cap`);
    out.push([parts.join('/'), text]);
  }
  return out;
}

export function addInline(i: { name?: unknown; description?: unknown; body?: unknown; files?: unknown; overwrite?: unknown }) {
  const name = typeof i.name === 'string' ? i.name : '';
  if (!NAME_RE.test(name)) throw new SkillError(400, `name must match ${NAME_RE} (lowercase letters, digits, hyphens; at most 64), got: ${JSON.stringify(i.name)}`);
  if (typeof i.description !== 'string' || !i.description.trim()) throw new SkillError(400, 'description is required: one line saying what the skill does and when to use it');
  if (i.body !== undefined && typeof i.body !== 'string') throw new SkillError(400, 'body must be text');
  const extra = checkFiles(i.files);
  const overwrite = i.overwrite === true || i.overwrite === 'true';

  const sources = loadSources(), store = sources.find((s) => s.id === STORE_ID)!;
  const elsewhere = sources.filter((s) => s.id !== STORE_ID && existsSync(join(s.path, name)));
  const inStore = existsSync(join(store.path, name));
  if (elsewhere.length && !(overwrite && inStore)) {
    // a name held by a read-only shelf is never replaced from here (overwrite reaches only the store's own copy)
    throw new SkillError(409, `a skill named "${name}" already exists in source "${elsewhere[0].id}" (read-only): pick another name`);
  }
  if (inStore && !overwrite) throw new SkillError(409, `a skill named "${name}" already exists in the store: pass overwrite:true to replace it (the old one moves to tombstones)`);

  mkdirSync(store.path, { recursive: true });
  const tmp = join(store.path, `.tmp-${name}-${process.pid}-${Date.now()}`);
  try {
    mkdirSync(tmp, { recursive: true });
    const md = `---\nname: ${name}\ndescription: ${yamlString(i.description.trim())}\n---\n\n${(i.body ?? '').toString().replace(/^\n+/, '')}`;
    writeFileSync(join(tmp, 'SKILL.md'), md.endsWith('\n') ? md : md + '\n');
    for (const [rel, text] of extra) { mkdirSync(dirname(join(tmp, rel)), { recursive: true }); writeFileSync(join(tmp, rel), text); }
    const target = join(store.path, name);
    const old = inStore ? tombstone(target, name) : undefined;
    renameSync(tmp, target);
    const s = scan().skills.find((k) => k.name === name && k.source === STORE_ID);
    return { added: name, source: STORE_ID, path: target, ...(old ? { replaced_to: old } : {}), skill: s ? view(s, listFiles(target, true, undefined, s.follow)) : undefined };
  } catch (e) {
    try { rmSync(tmp, { recursive: true }); } catch { /* the temp folder is ours; best effort */ }
    throw e;
  }
}

export function removeSkill(nameIn: unknown) {
  const name = typeof nameIn === 'string' ? nameIn.trim() : '';
  if (!NAME_RE.test(name)) throw new SkillError(400, `skill must be a folder name matching ${NAME_RE}, got: ${JSON.stringify(nameIn)}`);
  const sources = loadSources(), store = sources.find((s) => s.id === STORE_ID)!;
  const dir = join(store.path, name);
  if (existsSync(join(dir, 'SKILL.md'))) {
    return { removed: name, source: STORE_ID, tombstone: tombstone(dir, name) };
  }
  const holder = sources.find((s) => s.id !== STORE_ID && existsSync(join(s.path, name, 'SKILL.md')));
  if (holder) throw new SkillError(403, `refused: "${name}" lives in source "${holder.id}" (${holder.path}), which is read-only: arra only removes skills from the store`);
  throw new SkillError(404, `no skill named "${name}" in the store`);
}

export const storeNames = () => { try { return readdirSync(storeDir()).filter((n) => !n.startsWith('.')); } catch { return []; } };
