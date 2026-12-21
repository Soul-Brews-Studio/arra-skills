// sk-hybrid.ts: blend the lexical ranking with the vector ranking by reciprocal rank fusion (scale-free: a lexical score
// and a cosine never have to be compared). A skill is scored 1/(60+rank) in each list it appears in. The vector list is
// the skills whose cosine to the query is at least VEC_FLOOR, best VEC_TOP of them, so a nonsense query is not matched by
// "the nearest thing". A skill with no vector yet (still pending) is ranked by the lexical list alone.
import type { Scored } from './sk-search.ts';
import type { Skill } from './sk-shelf.ts';
import { cosine, type VectorRun } from './sk-vectors.ts';

export const RRF_K = 60;
export const VEC_TOP = 30;        // skills taken from the vector ranking
export const VEC_FLOOR = 0.3;     // cosine below this is not a match
const LEX_TOP = 50;               // skills taken from the lexical ranking

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

export function blend(lex: Scored[], skills: Skill[], run: Exclude<VectorRun, { reason: string }>, kk: number) {
  const vec = skills
    .map((s) => ({ s, cos: run.byName.has(s.name) ? cosine(run.query, run.byName.get(s.name)!) : -1 }))
    .filter((r) => r.cos >= VEC_FLOOR)
    .sort((a, b) => b.cos - a.cos || (a.s.name < b.s.name ? -1 : 1))
    .slice(0, VEC_TOP);
  const rows = new Map<string, { s: Skill; fused: number; lexical: number | null; cosine: number | null; matched: string[] }>();
  const row = (s: Skill) => { let r = rows.get(s.name); if (!r) rows.set(s.name, r = { s, fused: 0, lexical: null, cosine: null, matched: [] }); return r; };
  lex.slice(0, LEX_TOP).forEach(({ s, score, matched }, i) => { const r = row(s); r.fused += 1 / (RRF_K + i + 1); r.lexical = round(score, 2); r.matched = matched; });
  vec.forEach(({ s, cos }, i) => { const r = row(s); r.fused += 1 / (RRF_K + i + 1); r.cosine = round(cos, 3); r.matched = [...r.matched, 'vector']; });
  const ranked = [...rows.values()].sort((a, b) => b.fused - a.fused || (b.lexical ?? 0) - (a.lexical ?? 0) || (a.s.name < b.s.name ? -1 : 1));
  return {
    matches: ranked.length,
    results: ranked.slice(0, kk).map((r) => ({
      name: r.s.name, source: r.s.source, score: round(r.fused * 100, 2), matched: r.matched, lexical: r.lexical, cosine: r.cosine,
      description: r.s.description.slice(0, 300), path: r.s.dir,
    })),
  };
}
