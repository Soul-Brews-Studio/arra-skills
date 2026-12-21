// sk-vectors.ts: embeddings for search, through the one thing the plugin SDK gives a plugin for it: `ctx.host.vector`
// (SDK 0.2.2, asked for in plugin.json `host.needs`). `embed(texts, { model, type })` is core's configured embedder, so
// this file builds no connection, reads no key and adds no dependency. A skill is embedded as "name + description"; the
// vector is cached on disk by the sha256 of that text, so only a skill whose name or description changed is embedded
// again, and a model change starts a fresh cache. Nothing here throws: every failure comes back as a `reason`, and
// the caller then answers from the lexical index alone and says so.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { skillsHome } from './sk-config.ts';
import { sha256 } from './sk-files.ts';

/** The part of `host.vector` this plugin uses (docs/sdk/plugin-sdk.d.ts in the core repo). */
export interface HostVectorLike {
  models(): Promise<Record<string, { collection?: string; model?: string }>>;
  embed(texts: string[], opts?: { model?: string; type?: 'query' | 'passage' }): Promise<number[][]>;
}
export interface HostLike { vector?: HostVectorLike }

export const BATCH = 32;               // texts per embed call
export const MAX_TEXT = 2000;          // characters of "name + description" embedded
const DEFAULT_BUDGET_MS = 2500;        // how long one search may spend embedding skills it has no vector for (the handler timeout is 5 s)

/** ARRA_SKILLS_EMBED_BUDGET_MS, read on every call; skills past the budget are embedded by the next search. */
export const budgetMs = () => { const n = Number(process.env.ARRA_SKILLS_EMBED_BUDGET_MS); return Number.isFinite(n) && process.env.ARRA_SKILLS_EMBED_BUDGET_MS ? Math.max(0, n) : DEFAULT_BUDGET_MS; };
export const cachePath = () => join(skillsHome(), 'cache', 'vectors.json');
export const skillText = (name: string, description: string) => `${name}\n${description}`.slice(0, MAX_TEXT);

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export interface Embedder { id: string; embed(texts: string[], type: 'query' | 'passage'): Promise<Float32Array[]> }

const toF32 = (rows: unknown, want: number): Float32Array[] => {
  if (!Array.isArray(rows) || rows.length !== want) throw new Error(`embedder returned ${Array.isArray(rows) ? rows.length : 'no'} vectors for ${want} texts`);
  return rows.map((r) => {
    if (!Array.isArray(r) || !r.length || r.some((x) => typeof x !== 'number' || !Number.isFinite(x))) throw new Error('embedder returned a vector that is not a list of finite numbers');
    return Float32Array.from(r);
  });
};

/** The embedder of this call, or the reason there is none. The model is core's default pick (bge-m3, else the first). */
export async function embedderOf(host: HostLike | undefined): Promise<{ embedder: Embedder } | { reason: string }> {
  const v = host?.vector;
  if (!v || typeof v.embed !== 'function' || typeof v.models !== 'function') {
    return { reason: 'no embedder: this server gives the plugin no host.vector (it needs plugin SDK 0.2.2 or newer, and plugin.json host.needs ["vector"])' };
  }
  try {
    const models = await v.models();
    const keys = Object.keys(models ?? {});
    if (!keys.length) return { reason: 'no embedder: no embedding model is configured in arra (oracle_vector_set)' };
    const key = keys.includes('bge-m3') ? 'bge-m3' : keys[0];
    const id = `${key}/${models[key]?.model ?? ''}`;
    return { embedder: { id, embed: async (texts, type) => toF32(await v.embed(texts, { model: key, type }), texts.length) } };
  } catch (e) { return { reason: `embedder failed: ${msg(e)}` }; }
}

// ---- the cache: { v, model, items: { <sha256 of the text>: <base64 of the Float32 vector> } } ----
const enc = (f: Float32Array) => Buffer.from(f.buffer, f.byteOffset, f.byteLength).toString('base64');
const dec = (s: string) => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };

/** The cached vectors for `model`; an absent, unreadable or other-model file is an empty cache (it is rebuilt, never trusted). */
export function loadCache(model: string): Map<string, Float32Array> {
  const out = new Map<string, Float32Array>();
  try {
    const raw = JSON.parse(readFileSync(cachePath(), 'utf8'));
    if (raw?.v !== 1 || raw.model !== model || typeof raw.items !== 'object' || !raw.items) return out;
    for (const [sha, b64] of Object.entries(raw.items)) if (typeof b64 === 'string') out.set(sha, dec(b64));
  } catch { /* no cache yet, or a damaged one */ }
  return out;
}

function saveCache(model: string, items: Map<string, Float32Array>): string | undefined {
  try {
    mkdirSync(join(skillsHome(), 'cache'), { recursive: true });
    const tmp = `${cachePath()}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify({ v: 1, model, items: Object.fromEntries([...items].map(([k, f]) => [k, enc(f)])) }));
    renameSync(tmp, cachePath());
    return undefined;
  } catch (e) { return `could not write the vector cache: ${msg(e)}`; }
}

export interface VectorStats { model: string; skills: number; cached: number; embedded: number; pending: number; error?: string }
export type VectorRun = { reason: string } | { query: Float32Array; byName: Map<string, Float32Array>; stats: VectorStats };

/** The query vector and a vector per skill that has one. Skills with no cached vector are embedded now, in batches,
 *  until the time budget is spent; the rest stay `pending` and are embedded by the next search. */
export async function vectorsFor(host: HostLike | undefined, skills: { name: string; description: string }[], q: string): Promise<VectorRun> {
  const got = await embedderOf(host);
  if ('reason' in got) return got;
  const { embedder } = got;
  let query: Float32Array;
  try { [query] = await embedder.embed([q], 'query'); } catch (e) { return { reason: `embedder failed: ${msg(e)}` }; }
  const cache = loadCache(embedder.id);
  const shaOf = new Map(skills.map((s) => { const t = skillText(s.name, s.description); return [s.name, { t, sha: sha256(t) }] as const; }));
  const cached = [...shaOf.values()].filter((x) => cache.has(x.sha)).length;
  const need = new Map<string, string>();   // sha -> text, once per distinct text
  for (const { t, sha } of shaOf.values()) if (!cache.has(sha)) need.set(sha, t);
  const todo = [...need];
  let embedded = 0, error: string | undefined;
  const started = performance.now(), budget = budgetMs();
  for (let i = 0; i < todo.length && performance.now() - started <= budget; i += BATCH) {
    const batch = todo.slice(i, i + BATCH);
    try {
      const rows = await embedder.embed(batch.map(([, t]) => t), 'passage');
      batch.forEach(([sha], j) => cache.set(sha, rows[j]));
      embedded += batch.length;
    } catch (e) { error = `embedder failed: ${msg(e)}`; break; }
  }
  if (embedded) {
    const live = new Set([...shaOf.values()].map((x) => x.sha));
    for (const k of [...cache.keys()]) if (!live.has(k)) cache.delete(k);   // drop vectors of skills that are gone or were edited
    error = saveCache(embedder.id, cache) ?? error;
  }
  const byName = new Map<string, Float32Array>();
  for (const [name, { sha }] of shaOf) { const v = cache.get(sha); if (v) byName.set(name, v); }
  if (!byName.size) return { reason: error ?? 'no skill has a vector yet (the embedding time budget was spent before the first batch)' };
  return { query, byName, stats: { model: embedder.id, skills: skills.length, cached, embedded, pending: skills.length - byName.size, ...(error ? { error } : {}) } };
}

export function cosine(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
