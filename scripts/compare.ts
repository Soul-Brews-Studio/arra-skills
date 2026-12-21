// Compare the plugin's search (from a running arra, hybrid when it has an embedder) with lexical-only search of the
// same shelf, on ten real queries, top 3 each, so the owner can judge retiring the old `skills` MCP. Read-only.
// Run on the machine arra runs on:  bun scripts/compare.ts [--url http://127.0.0.1:47778] [-k 3] ["query" ...]
// ARRA_URL also sets the server. Exit 0 = both sides answered; 2 = the plugin side failed (the lexical side still prints).
import { compareRows, formatRows, QUERIES } from './compare-lib.ts';

const argv = process.argv.slice(2);
const opt = (flag: string) => { const i = argv.indexOf(flag); if (i < 0) return undefined; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const url = (opt('--url') ?? process.env.ARRA_URL ?? 'http://127.0.0.1:47778').replace(/\/$/, '');
const k = Math.max(1, Math.min(10, Number(opt('-k') ?? 3) || 3));
const given = argv.map((q) => q.trim()).filter(Boolean);
const queries = given.length ? given : QUERIES;

async function plugin(q: string, kk: number) {
  const res = await fetch(`${url}/api/v1/plugins/skills/search?q=${encodeURIComponent(q)}&k=${kk}`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return res.json();
}

console.log(`plugin search: ${url}/api/v1/plugins/skills/search   |   lexical only: this process, same shelf`);
console.log(`columns: plugin top-${k}  |  lexical top-${k}`);
const rows = await compareRows(queries, plugin, k);
console.log(formatRows(rows, k));
process.exit(rows.some((r) => r.mode === 'error') ? 2 : 0);
