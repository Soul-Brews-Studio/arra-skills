// compare-lib.ts: put the plugin's search (what an agent gets from oracle_skills: hybrid when arra has an embedder)
// next to lexical-only search of the same shelf, query by query, top k each. Read-only. The plugin side is any
// function that answers like the `search` action; the lexical side is searchSkills with no host, in this process.
import { searchSkills } from '../sk-search.ts';

/** Ten things an agent really asks the shelf for, Thai and English. */
export const QUERIES = [
  'วาด ascii diagram',
  'worktree for a new branch',
  'restart server before reboot',
  'ถอดเสียงจากไฟล์เสียง',
  'kill a process eating cpu',
  'post a reel to facebook',
  'session retrospective',
  'read text from a screenshot',
  'bump calver version',
  'เขียนหนังสือ',
];

export type Searcher = (q: string, k: number) => Promise<any>;

export interface Row {
  q: string;
  mode: string;              // the plugin's own mode: hybrid, lexical, or error
  note?: string;             // why the plugin answered lexical, or why it failed
  plugin: string[];
  lexical: string[];
  overlap: number;           // names in both top-k lists
  sameTop1: boolean;
  total: { plugin?: number; lexical: number };
}

const names = (r: any): string[] => (Array.isArray(r?.results) ? r.results.map((x: any) => String(x.name)) : []);

export async function compareRows(queries: string[], plugin: Searcher, k = 3): Promise<Row[]> {
  const rows: Row[] = [];
  for (const q of queries) {
    const lex: any = await searchSkills(q, k);
    let p: any, note: string | undefined;
    try { p = await plugin(q, k); } catch (e) { note = e instanceof Error ? e.message : String(e); }
    const a = names(p), b = names(lex);
    const mode = note ? 'error' : String(p?.mode ?? 'unknown');
    if (!note && mode === 'lexical') note = p?.reason;
    rows.push({
      q, mode, ...(note ? { note } : {}), plugin: a, lexical: b,
      overlap: a.filter((n) => b.includes(n)).length,
      sameTop1: a.length > 0 && a[0] === b[0],
      total: { ...(typeof p?.total === 'number' ? { plugin: p.total } : {}), lexical: lex.total },
    });
  }
  return rows;
}

/** A plain-text report: per query the two top-k lists side by side, then one summary line. */
export function formatRows(rows: Row[], k = 3): string {
  const out: string[] = [];
  const w = Math.max(10, ...rows.flatMap((r) => r.plugin.map((n) => n.length)));
  for (const r of rows) {
    out.push(`\n"${r.q}"  plugin=${r.mode}${r.note ? ` (${r.note})` : ''}  overlap ${r.overlap}/${k}${r.sameTop1 ? ', same #1' : ''}`);
    for (let i = 0; i < k; i++) out.push(`  ${i + 1}. ${(r.plugin[i] ?? '-').padEnd(w)}  | ${r.lexical[i] ?? '-'}`);
  }
  const hybrid = rows.filter((r) => r.mode === 'hybrid').length;
  const shelves = new Set(rows.map((r) => `${r.total.plugin ?? '?'}/${r.total.lexical}`));
  out.push(`\nsummary: ${rows.length} queries, plugin hybrid in ${hybrid}, same #1 in ${rows.filter((r) => r.sameTop1).length}, ` +
    `top-${k} overlap ${rows.reduce((s, r) => s + r.overlap, 0)}/${rows.length * k}`);
  if (shelves.size !== 1 || [...shelves][0].split('/')[0] !== [...shelves][0].split('/')[1]) {
    out.push(`warning: the two sides saw different shelves (plugin/lexical skill counts: ${[...shelves].join(', ')}); is the server on another machine?`);
  }
  return out.join('\n');
}
