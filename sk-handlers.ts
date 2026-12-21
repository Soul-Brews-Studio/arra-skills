// sk-handlers.ts: one function per action, shared by the HTTP routes and the MCP tool. The loader calls a handler with
// { source, query, body, args, config }; an MCP call carries its arguments in `body`, a route in `query` and/or `body`.
// It sends the returned object as JSON; { ok: false, status, error } is its error shape, and the keys `ok`, `body`
// and `output` are the loader's own (a result must not use them: SKILL.md text is returned as `content`).
import { SkillError } from './sk-files.ts';
import type { HostLike } from './sk-vectors.ts';
import { searchSkills } from './sk-search.ts';
import { getSkill, listSkills, readSkillFile } from './sk-shelf.ts';
import { addSource, sourcesOp } from './sk-sources.ts';
import { addInline, removeSkill } from './sk-write.ts';

// `host` is the SDK's ctx.host (docs/design/plugin-sdk-server.md in arra): only host.vector is used, for search.
export type Ctx = { source?: string; query?: Record<string, unknown>; body?: unknown; args?: unknown; host?: HostLike };
type In = Record<string, unknown>;

const isObj = (v: unknown): v is In => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Route: query first, a JSON body over it. MCP: the arguments object. */
export function inputOf(c: Ctx): In {
  if (c.source === 'mcp') return isObj(c.body) ? c.body : Array.isArray(c.args) && isObj(c.args[0]) ? c.args[0] : {};
  return { ...(isObj(c.query) ? c.query : {}), ...(isObj(c.body) ? c.body : {}) };
}

const fail = (status: number, error: string) => ({ ok: false, status, error });
const skillOf = (i: In) => i.skill ?? i.name;

async function run(c: Ctx, fn: (i: In) => unknown) {
  try { return await fn(inputOf(c)); } catch (e) {
    if (e instanceof SkillError) return fail(e.status, e.message);
    return fail(500, e instanceof Error ? e.message : String(e));
  }
}

export const list = (c: Ctx) => run(c, (i) => listSkills(typeof i.source_id === 'string' && i.source_id ? i.source_id : undefined));
export const search = (c: Ctx) => run(c, (i) => searchSkills(i.q, i.k, c.host));
// get with a `path` reads that one file (an MCP agent has no `file` action); without it, the skill and all its files
export const get = (c: Ctx) => run(c, (i) => (typeof i.path === 'string' && i.path ? readSkillFile(skillOf(i), i.path) : getSkill(skillOf(i))));
export const file = (c: Ctx) => run(c, (i) => readSkillFile(skillOf(i), i.path));
export const add = (c: Ctx) => run(c, (i) => {
  const from = i.from_path;
  if (typeof from === 'string' && from) return addSource(from, i.source_id);
  return addInline({ name: i.name, description: i.description, body: i.body, files: i.files, overwrite: i.overwrite });
});
export const remove = (c: Ctx) => run(c, (i) => removeSkill(skillOf(i)));
export const sources = (c: Ctx) => run(c, (i) => sourcesOp(i.op, i));

const ACTIONS: Record<string, (c: Ctx) => unknown> = { list, search, get, add, remove, sources };

/** MCP oracle_skills: `action` picks the function; every other field is that function's input. */
export async function skills(c: Ctx) {
  const action = String(inputOf(c).action ?? '');
  const fn = ACTIONS[action];
  if (!fn) return fail(400, `action must be one of ${Object.keys(ACTIONS).join(' | ')}, got: ${JSON.stringify(inputOf(c).action)}`);
  return fn(c);
}
