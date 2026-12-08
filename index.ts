// skills: the server side. Seven routes under /api/plugins/skills/ (the loader mounts a route's `path` as written) and
// one MCP tool, oracle_skills, over the same functions. The shelf is read live from disk on every call (sk-shelf.ts).
// The Studio page (skills.mjs and the ui[] modules) is the rest of the plugin.
export { list, search, get, file, add, remove, sources, skills } from './sk-handlers.ts';
export default () => ({ ok: true });
