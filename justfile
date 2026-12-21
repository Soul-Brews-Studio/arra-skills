# skills: the arra skills plugin (server side). `just` lists the recipes.
# ARRA_SKILLS_HOME: where the store, sources.json and tombstones live; default ~/.arra/skills.
plugins := env_var_or_default("ARRA_PLUGINS", env_var("HOME") + "/.arra/plugins")

default:
    @just --list

# parse every server file and every page module, and check plugin.json is valid JSON
check:
    bun build --no-bundle index.ts sk-*.ts --outdir /tmp/arra-skills-check >/dev/null
    for f in *.mjs; do [ -e "$f" ] && { node --check "$f" || exit 1; }; done; true
    bun -e 'JSON.parse(require("fs").readFileSync("plugin.json","utf8"))' && echo "ok: server files parse, plugin.json is JSON"

# the shelf reader, search, add/remove and the safety rules (temp dirs only)
test:
    bun test --isolate tests/

# time list and search on the real shelf (read-only): bun scripts/bench.ts
bench:
    bun scripts/bench.ts

# plugin search of a running arra vs lexical-only on ten real queries: just compare --url http://127.0.0.1:47778
compare *ARGS:
    bun scripts/compare.ts {{ARGS}}

# copy this checkout into arra's plugin folder (a no-op when it already is that folder)
install:
    #!/usr/bin/env bash
    set -euo pipefail
    dest="{{plugins}}/skills"
    if [ "$(cd "$dest" 2>/dev/null && pwd -P)" = "$(pwd -P)" ]; then echo "already installed here: $dest"; exit 0; fi
    mkdir -p "$dest"
    rsync -a --exclude .git --exclude node_modules --exclude tests --exclude scripts ./ "$dest/"
    echo "installed: $dest (arra picks it up without a restart)"

# bump the CalVer version (yy.m.d-alpha.HMM) in plugin.json and package.json; `just calver --check` only prints
calver *ARGS:
    bun scripts/calver.ts {{ARGS}}
