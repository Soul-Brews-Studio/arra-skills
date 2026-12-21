// Read-only measurement on the real shelf: count, cold and warm list, cold and warm search, top 3 of four queries.
// Calls the functions directly (no server). Run: bun scripts/bench.ts   (ARRA_SKILLS_HOME / ARRA_SKILLS_CLAUDE_DIR apply)
import { listSkills } from '../sk-shelf.ts';
import { searchSkills } from '../sk-search.ts';

const ms = (t: number) => `${(performance.now() - t).toFixed(1)} ms`;
let t = performance.now();
const first: any = listSkills();
console.log(`list cold: ${first.count} skills (${first.sources.map((s: any) => `${s.id}=${s.skills}`).join(', ')}), shadowed ${first.shadowed.length}, ${ms(t)}`);
console.log(`warnings: ${first.skills.filter((s: any) => s.warnings).length} skills carry at least one`);
console.log(`bytes of the list as JSON: ${JSON.stringify(first).length}`);
for (let i = 1; i <= 3; i++) { t = performance.now(); listSkills(); console.log(`list warm #${i}: ${ms(t)}`); }

const queries = ['วาด ascii diagram', 'worktree', 'book teaser', 'restart server'];
t = performance.now(); await searchSkills(queries[0], 3); console.log(`search cold (builds the token index): ${ms(t)}`);
for (const q of queries) {
  t = performance.now();
  const r: any = await searchSkills(q, 3);
  console.log(`\nsearch "${q}"  (${ms(t)}, ${r.matches} matches)`);
  for (const x of r.results) console.log(`  ${String(x.score).padStart(6)}  ${x.name.padEnd(28)} [${x.matched.join(',')}]  ${x.description.slice(0, 70)}`);
}
