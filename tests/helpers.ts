// A throwaway shelf: ARRA_SKILLS_HOME and ARRA_SKILLS_CLAUDE_DIR point at temp dirs, so no test touches the real one.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { clearCache } from '../sk-shelf.ts';

export interface Env { root: string; home: string; claude: string; store: string; outside: string }

let last = '';
process.on('exit', () => { if (last) rmSync(last, { recursive: true, force: true }); });   // the temp shelf is ours

export function freshEnv(): Env {
  if (last) rmSync(last, { recursive: true, force: true });
  const root = mkdtempSync(join(tmpdir(), 'arra-skills-test-'));
  last = root;
  const env = { root, home: join(root, 'home'), claude: join(root, 'claude'), store: join(root, 'home', 'store'), outside: join(root, 'outside') };
  mkdirSync(env.claude, { recursive: true }); mkdirSync(env.outside, { recursive: true });
  process.env.ARRA_SKILLS_HOME = env.home;
  process.env.ARRA_SKILLS_CLAUDE_DIR = env.claude;
  clearCache();
  return env;
}

/** A skill folder under `shelf`: SKILL.md from name/description/body, plus any extra files (path -> text). */
export function skill(shelf: string, name: string, o: { description?: string; body?: string; fm?: string; files?: Record<string, string> } = {}) {
  const dir = join(shelf, name);
  mkdirSync(dir, { recursive: true });
  const fm = o.fm ?? `name: ${name}\ndescription: ${o.description ?? `Does ${name} things`}\n`;
  writeFileSync(join(dir, 'SKILL.md'), `---\n${fm}---\n\n${o.body ?? `# ${name}\n\nBody of ${name}.\n`}`);
  for (const [rel, text] of Object.entries(o.files ?? {})) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return dir;
}

/** Call a handler the way the loader does: an API route (query/body) or an MCP call (arguments in body). */
export const api = (fn: (c: any) => any, query: Record<string, unknown> = {}, body?: unknown, host?: unknown) => fn({ source: 'api', query, body, host });
export const mcp = (fn: (c: any) => any, args: Record<string, unknown>, host?: unknown) => fn({ source: 'mcp', args: [args], body: args, host });

/** Write sources.json with the default two shelves; `follow` is the `claude` source's follow_links_into (sources.json is the opt-in). */
export function optIn(e: Env, follow: unknown) {
  mkdirSync(e.home, { recursive: true });
  const claude = { id: 'claude', path: e.claude, writable: false, follow_links_into: follow };
  writeFileSync(join(e.home, 'sources.json'), JSON.stringify({ sources: [{ id: 'store', path: e.store, writable: true }, claude] }));
}

/** A shared SKILL.md in `target` that `shelf/<name>/SKILL.md` links to (a skill whose SKILL.md is a symlink). */
export function linkedSkillMd(shelf: string, target: string, name: string, text = `---\nname: ${name}\ndescription: shared text of ${name}\n---\nshared body`) {
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, `${name}.md`), text);
  mkdirSync(join(shelf, name), { recursive: true });
  symlinkSync(join(target, `${name}.md`), join(shelf, name, 'SKILL.md'));
  return join(shelf, name);
}
