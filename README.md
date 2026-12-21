# arra-skills

arra serves the agent skill shelf of its own machine (`~/.claude/skills` plus a writable store) over MCP and HTTP, read live from disk, searchable in Thai or English (lexical, blended with vectors when arra has an embedder), and lets an agent add or register skills. Workspace > **Skills** is the Studio page.

## Install

```
maw plugin install Soul-Brews-Studio/arra-skills
arra plugin install Soul-Brews-Studio/arra-skills
```

Update: `maw plugin update skills`

No restart: the plugin lands in `~/.arra/plugins/skills`, the **Skills** tab appears under Workspace (`/skills`), and the MCP tool `oracle_skills` shows in `tools/list`. Needs Bun (for `Bun.YAML` and `bun test`) and an arra with plugin SDK 0.2.2 or newer (`plugin.json` asks for `host.vector`; an older arra marks the plugin degraded instead of running it without the embedder).

## Quick start

Nothing to configure: the defaults read `~/.claude/skills` and write only to `~/.arra/skills/store/`.

MCP (one tool, `oracle_skills`, the field `action` picks what it does):

```
oracle_skills {"action":"list"}
oracle_skills {"action":"search","q":"วาด ascii diagram","k":3}
oracle_skills {"action":"get","skill":"ascii-diagram"}
oracle_skills {"action":"get","skill":"ascii-diagram","path":"references/guide.md"}
oracle_skills {"action":"add","name":"my-skill","description":"Does X. Use when Y.","body":"# My skill\n\nSteps...","files":{"refs/a.md":"text"}}
oracle_skills {"action":"add","from_path":"/path/to/folder-of-skills","source_id":"team"}
oracle_skills {"action":"remove","skill":"my-skill"}
oracle_skills {"action":"sources","op":"list"}
```

HTTP (the same functions; arra on `127.0.0.1:47778` by default):

```
curl -s 'http://127.0.0.1:47778/api/plugins/skills/list'
curl -s 'http://127.0.0.1:47778/api/plugins/skills/search?q=worktree&k=3'
curl -s 'http://127.0.0.1:47778/api/plugins/skills/get?skill=ascii-diagram'
curl -s 'http://127.0.0.1:47778/api/plugins/skills/file?skill=ascii-diagram&path=SKILL.md'
curl -s -X POST 'http://127.0.0.1:47778/api/plugins/skills/add' -H 'content-type: application/json' \
  -d '{"name":"my-skill","description":"Does X. Use when Y.","body":"# My skill"}'
curl -s -X POST 'http://127.0.0.1:47778/api/plugins/skills/remove' -H 'content-type: application/json' -d '{"skill":"my-skill"}'
curl -s 'http://127.0.0.1:47778/api/plugins/skills/sources'
```

| action / route | input | answers |
|---|---|---|
| `list` | `source_id` (optional) | every skill: name, source, path, description, files (SKILL.md first), SKILL.md size and sha256, other frontmatter under `meta`, `warnings`; plus `sources` and `shadowed` |
| `search` | `q`, `k` (default 5, at most 50) | top skills with `score` and which fields matched (`name`, `description`, `body`, `vector`); `mode` is `hybrid` or `lexical`, and `lexical` carries a `reason` (see Search below) |
| `get` | `skill`, optional `path` | the skill, its SKILL.md text as `content`, every file with size and sha256; with `path`, that one text file |
| `file` (HTTP) | `skill`, `path` | one text file of a skill: `content`, size, sha256 |
| `add` | `name`, `description`, `body`, `files`, `overwrite`; or `from_path` | inline: writes `<store>/<name>/SKILL.md`; `from_path`: registers a read-only source |
| `remove` | `skill` | store skills only; moves the folder to `tombstones/` and returns that path |
| `sources` | `op` = `list` / `add` (`path` or `from_path`, `source_id`) / `remove` (`source_id`) | the registered shelves; `remove` only unregisters |

Errors come back as `{"ok":false,"error":"..."}` with the status (400 bad input, 403 refused, 404 not found, 409 name taken, 413 over 1 MB, 415 binary).

## Configuration

| env | default | what |
|---|---|---|
| `ARRA_SKILLS_HOME` | `~/.arra/skills` | holds `store/`, `sources.json`, `tombstones/` |
| `ARRA_SKILLS_CLAUDE_DIR` | `~/.claude/skills` | the default read-only `claude` source (tests point it at a temp dir) |
| `ARRA_SKILLS_EMBED_BUDGET_MS` | `2500` | how long one search may spend embedding skills that have no cached vector yet; the rest wait for the next search |
| `ARRA_PLUGIN_TIMEOUT_MS` | `5000` | arra's own handler timeout, not read here; a cold list takes about 40 ms |

`~/.arra/skills/sources.json` is the registry (`{"sources":[{"id","path","writable"}]}`, first source wins a name). No file means the two defaults: `store` (writable) and `claude` (read-only). Only `store` is ever writable. Changes to the file or the shelves apply on the next call.

A source may carry `"follow_links_into": ["/absolute/root", ...]` (see Safety). Only the owner edits that field in the file: `sources add` never sets it, and rewrites of the file keep it.

## Safety

- **Symlinked skill folders are normal** (66 of 493 on the real shelf). The skill folder is resolved first; a FILE whose real path leaves it is refused (403), and so are `..` segments and absolute paths (400). A skill is looked up by name, never joined into a path.
- A SKILL.md that is itself a symlink out of its folder is listed with a warning but `get` and `file` refuse it.
- **Opting in to links that leave a skill folder.** The default above stays. To follow them for one source, list the folders they may point into in `sources.json`:

  ```json
  { "sources": [ { "id": "claude", "path": "~/.claude/skills", "follow_links_into": ["/srv/shared-skills"] } ] }
  ```

  A symlink (a SKILL.md, a file, or a folder inside a skill) is then followed only when its **real** target, the end of the whole link chain, is inside one of those roots. The roots are compared on a path boundary (`/srv/shared-skills-evil` is not inside `/srv/shared-skills`), `~/` is expanded, and relative paths and `/` are ignored. A target anywhere else, a chain that ends elsewhere, `..` segments and absolute request paths stay refused. The opt-in is per source and applies only to that source's skills. A refused SKILL.md symlink shows in `list` as a warning that names the source, the file to edit and the field to set.
- `file` and `get` read text only, at most 1 MB; a binary file is refused with a message.
- Dotfiles, `__pycache__`, `*.pyc` and `node_modules` are neither listed nor readable.
- `remove` and `add` with `overwrite` never delete: the old folder moves to `<home>/tombstones/<name>-<YYYYMMDD-HHMMSS>/`. A skill of a read-only source cannot be removed or overwritten here; the error names the source.

## Notes

- **Live, not a snapshot.** Each call lists the source folders and stats every SKILL.md; a file is parsed again only when its path, mtime or size changed. New or edited skills show on the next call.
- **Search is lexical, and hybrid when arra has an embedder.** Lexical: name x3, description x2, body x1 per query token, tokens from `Intl.Segmenter` (word granularity, so Thai splits into words), lowercased; a name that starts with the token earns a bonus, rarer tokens weigh more, and a skill that matches more of the tokens wins. The first 100,000 characters of a body are indexed.
- **Vectors** come from arra's own embedder through `ctx.host.vector.embed` (no dependency, no key or endpoint in this plugin). A skill is embedded as `name + description`; the vectors are cached in `<ARRA_SKILLS_HOME>/cache/vectors.json` by the sha256 of that text and by model, so only a skill whose name or description changed is embedded again, and a new model starts a fresh cache. The lexical and the vector rankings are fused by reciprocal rank (a skill scores `1/(60+rank)` in each list), so a Thai sentence or a synonym that shares no word with a description can still find it. Only the 30 nearest skills with a cosine of at least 0.3 count as vector matches, so a nonsense query finds nothing.
- **The answer says which engine ran.** `mode: "hybrid"` carries `vectors: { model, skills, cached, embedded, pending }`, and each hit has `lexical` and `cosine` (null when that list did not find it). `mode: "lexical"` carries `reason`: no `host.vector` (older arra), no embedding model configured, or the embedder failed (`embedder failed: ...`). A search never fails because of the embedder. On a cold shelf the first searches embed within `ARRA_SKILLS_EMBED_BUDGET_MS`; skills still `pending` are ranked lexically until a later search embeds them.
- **Frontmatter is forgiving.** A missing or different `name` falls back to the folder name; a missing `description` falls back to the first paragraph; YAML that is not strict is read line by line. Each case is a `warnings` entry, never an exclusion.
- **Result keys.** A plugin result must not use the keys `ok`, `body` or `output` (arra reads them as its own), so SKILL.md text is returned as `content`.
- **MCP has no `file` action.** `get` with `path` reads one file; the `file` route exists for HTTP.

## Development

```
git clone https://github.com/Soul-Brews-Studio/arra-skills && cd arra-skills
just test       # bun test --isolate tests/  (temp dirs only, the real shelf is never touched)
just check      # parse every server file and page module, validate plugin.json
just bench      # time list and search on the real shelf (read-only)
just compare    # plugin search of a running arra vs lexical-only, top 3 of ten real queries (read-only)
just install    # copy this checkout to ~/.arra/plugins/skills
```

`just compare` (or `bun scripts/compare.ts --url http://127.0.0.1:47778 [-k 3] ["query" ...]`) runs on the machine arra runs on: it prints the plugin's top 3 (from `/api/v1/plugins/skills/search`, hybrid when arra has an embedder) beside the lexical-only top 3 of the same shelf, then how often the two agree. A plugin that answered lexical says why; different skill counts on the two sides print a warning.

Files stay at 250 lines or fewer. The server side is `index.ts` plus `sk-*.ts`; the Studio page is `skills.mjs` and the `sk-*.mjs` modules listed in `plugin.json`.

Versioning: CalVer `yy.m.d-alpha.HMM`, `just calver` to bump.
