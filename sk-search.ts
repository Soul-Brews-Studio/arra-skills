// sk-search.ts: lexical search over the shelf. Score = name x3 + description x2 + body x1 per query token, tokens from
// Intl.Segmenter (word granularity, so Thai splits into words), lowercased. A name that starts with a token earns a
// prefix bonus; rarer tokens weigh more; a skill that matches more of the query tokens beats one that matches fewer.
// The token counts of a skill are built once per SKILL.md version (they live on its cache entry in sk-shelf.ts).
// When the host offers an embedder (sk-vectors.ts), the lexical ranking is blended with a vector ranking (sk-hybrid.ts)
// and the answer says `mode: "hybrid"`; otherwise it is lexical only and says `mode: "lexical"` with the reason.
import { SkillError } from './sk-files.ts';
import { blend } from './sk-hybrid.ts';
import { scan, type Entry, type Shelf, type Skill } from './sk-shelf.ts';
import { vectorsFor, type HostLike } from './sk-vectors.ts';

const BODY_CAP = 100_000;   // characters of body indexed per skill: bounds the cold build on a shelf with giant skills
const seg = new Intl.Segmenter(undefined, { granularity: 'word' });

type Tf = Map<string, number>;
interface Index { name: Tf; desc: Tf; body: Tf; nameText: string; descText: string }

export function tokens(text: string): string[] {
  const out: string[] = [];
  for (const s of seg.segment(text.toLowerCase())) {
    if (!s.isWordLike) continue;
    for (const piece of s.segment.split('_')) if (piece) out.push(piece);
  }
  return out;
}

const count = (list: string[]): Tf => { const m: Tf = new Map(); for (const t of list) m.set(t, (m.get(t) ?? 0) + 1); return m; };

function indexOf(skill: Skill): Index {
  const e: Entry = skill.entry;
  if (!e.idx) e.idx = { name: count(tokens(skill.name)), desc: count(tokens(skill.description)), body: count(tokens(e.body.slice(0, BODY_CAP))), nameText: skill.name.toLowerCase(), descText: skill.description.toLowerCase() } satisfies Index;
  return e.idx as Index;
}

const damp = (tf: number) => 1 + 0.25 * Math.log(tf);

function scoreToken(ix: Index, t: string): { name: number; desc: number; body: number } {
  let name = 0;
  if (ix.name.has(t)) name = 3;
  else if (t.length >= 2 && [...ix.name.keys()].some((k) => k.startsWith(t))) name = 2.4;   // prefix of a name word
  else if (t.length >= 3 && ix.nameText.includes(t)) name = 1.8;
  if (name && ix.nameText.startsWith(t)) name += 1;   // the whole name starts with it: the strongest prefix signal
  const dtf = ix.desc.get(t);
  const desc = dtf ? 2 * damp(dtf) : t.length >= 3 && ix.descText.includes(t) ? 1 : 0;
  const btf = ix.body.get(t);
  return { name, desc, body: btf ? damp(btf) : 0 };
}

export interface Scored { s: Skill; score: number; matched: string[] }

/** Every skill that matches at least one query token, best first. */
export function lexicalRank(shelf: Shelf, qt: string[]): Scored[] {
  const rows = shelf.skills.map((s) => ({ s, ix: indexOf(s) }));
  const weight = new Map<string, number>();
  for (const t of qt) {
    const df = rows.filter(({ ix }) => ix.name.has(t) || ix.desc.has(t) || ix.body.has(t) || ix.nameText.includes(t)).length;
    weight.set(t, df ? 0.5 + Math.log(1 + rows.length / df) / Math.log(1 + rows.length) : 0);
  }
  return rows.map(({ s, ix }) => {
    let total = 0, hits = 0;
    const matched = new Set<string>();
    for (const t of qt) {
      const r = scoreToken(ix, t), sum = r.name + r.desc + r.body;
      if (!sum) continue;
      hits++; total += sum * (weight.get(t) ?? 1);
      if (r.name) matched.add('name'); if (r.desc) matched.add('description'); if (r.body) matched.add('body');
    }
    const score = total * (0.25 + 0.75 * (hits / qt.length));
    return { s, score, matched: ['name', 'description', 'body'].filter((f) => matched.has(f)) };
  }).filter((r) => r.score > 0).sort((a, b) => b.score - a.score || (a.s.name < b.s.name ? -1 : 1));
}

const lexicalHit = ({ s, score, matched }: Scored) => ({
  name: s.name, source: s.source, score: Math.round(score * 100) / 100, matched, description: s.description.slice(0, 300), path: s.dir,
});

/** `host` is the loader's `ctx.host`; without `host.vector` (or when the embedder fails) the answer is lexical and says why. */
export async function searchSkills(q: unknown, k: unknown, host?: HostLike) {
  const query = typeof q === 'string' ? q.trim() : '';
  if (!query) throw new SkillError(400, 'q is required (what you want to do, Thai or English)');
  const kk = Math.min(50, Math.max(1, Number.isFinite(Number(k)) && k !== undefined && k !== '' ? Math.trunc(Number(k)) : 5));
  const qt = [...new Set(tokens(query))];
  const shelf = scan();
  if (!qt.length) return { q: query, k: kk, mode: 'lexical', total: shelf.skills.length, results: [] };
  const lex = lexicalRank(shelf, qt);
  const run = shelf.skills.length ? await vectorsFor(host, shelf.skills, query) : { reason: 'the shelf is empty' };
  if ('reason' in run) {
    return { q: query, k: kk, mode: 'lexical', reason: run.reason, total: shelf.skills.length, matches: lex.length, results: lex.slice(0, kk).map(lexicalHit) };
  }
  const { results, matches } = blend(lex, shelf.skills, run, kk);
  return { q: query, k: kk, mode: 'hybrid', vectors: run.stats, total: shelf.skills.length, matches, results };
}
