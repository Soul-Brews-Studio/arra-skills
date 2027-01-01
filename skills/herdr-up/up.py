#!/usr/bin/env python3
"""/herdr-up — who works stands up in Local, who is quiet for long goes down to scrum.

Plan only by default (read-only). --go moves, one space at a time, behind a claim file.

  up.py                 # the plan: who goes up, who goes down, and why
  up.py --go            # do it (claim-file guarded; never a working/waiting agent)
  up.py <name>          # bring one agent of scrum up to Local now (plan; add --go to do it)
  up.py --stale 90      # minutes of quiet that sends a Local agent down (default 120 = 2h)
  up.py --cap 5         # most warm agents kept in Local (default 5; time wins over the cap)

Local = the base herdr session `default`. scrum = the session labelled "scrum projects".
Activity = assistant tool calls in the last <stale> minutes, read from the transcript
(never herdr's `idle`: a broadcast wakes everybody). A ⌘J/⌘L line is a user message, not a
tool call, so it never counts as work.
"""
import datetime as dt
import glob
import json
import os
import re
import subprocess
import sys

UP_SESSION = os.environ.get("HERDR_UP_LOCAL", "default")   # the "Local" group = base herdr.sock
DOWN_SESSION = os.environ.get("HERDR_UP_SCRUM", "scrum")    # "scrum projects"
NEVER = {"nat-oracle", "nat oracle", "laris-team", "laris-co"}  # names that never move
CLAIM_DIR = "/opt/tmp/the-one/now"

SELF_PANE = os.environ.get("HERDR_PANE_ID", "")             # the pane running this skill — never moved
ENV = {k: v for k, v in os.environ.items() if k not in ("HERDR_PANE_ID", "HERDR_SOCKET_PATH")}


def run(args, timeout=15):
    try:
        return subprocess.run(args, env=ENV, capture_output=True, text=True, timeout=timeout).stdout
    except Exception:
        return ""


def agents(session):
    try:
        A = json.loads(run(["herdr", "--session", session, "agent", "list"]))["result"]["agents"]
    except Exception:
        return []
    out = []
    for a in A:
        out.append({
            "pane": a["pane_id"],
            "ws": a["pane_id"].split(":")[0],
            "name": a.get("name") or os.path.basename(a.get("cwd") or "?"),
            "status": a.get("agent_status", "?"),
            "cwd": a.get("cwd") or "",
            "sid": (a.get("agent_session") or {}).get("value") or "",
        })
    return out


def panes(session):
    """ws_id -> list of pane dicts, so we can spot a space with a second (non-agent) pane."""
    try:
        P = json.loads(run(["herdr", "--session", session, "pane", "list"]))["result"]["panes"]
    except Exception:
        return {}
    by = {}
    for p in P:
        by.setdefault(p.get("workspace_id"), []).append(p)
    return by


def activity(sid, cut):
    """(tool calls since cut, last-call local HH:MM) from the transcript. Read only."""
    if not sid:
        return 0, ""
    n, last = 0, ""
    for f in glob.glob(os.path.expanduser(f"~/.claude/projects/*/{sid}.jsonl")):
        try:
            with open(f, "rb") as h:
                if os.path.getsize(f) > 25_000_000:
                    h.seek(os.path.getsize(f) - 25_000_000)
                    h.readline()
                for line in h:
                    if b'"tool_use"' not in line:
                        continue
                    try:
                        d = json.loads(line)
                    except Exception:
                        continue
                    t = d.get("timestamp", "")
                    if d.get("type") == "assistant" and t:
                        when = dt.datetime.fromisoformat(t.replace("Z", "+00:00"))
                        if when > cut:
                            n += 1
                            last = t
        except Exception:
            continue
    loc = dt.datetime.fromisoformat(last.replace("Z", "+00:00")).astimezone().strftime("%H:%M") if last else ""
    return n, loc


def has_channels(session, pane):
    """True when the agent is a Discord body (--channels / DISCORD_BOT_TOKEN): it comes back deaf, never move it.

    process-info gives result.process_info.{foreground_process_group_id, foreground_processes[]}; the claude
    process is the group leader, its MCP children sit in the same group. Scan the whole group's cmdline + env.
    """
    try:
        info = (json.loads(run(["herdr", "--session", session, "pane", "process-info", "--pane", pane]))
                .get("result") or {}).get("process_info") or {}
    except Exception:
        return False
    pgid = info.get("foreground_process_group_id")
    blobs = [p.get("cmdline", "") for p in (info.get("foreground_processes") or [])]
    pids = set()
    if pgid:
        pids.add(str(pgid))
        pids.update(run(["pgrep", "-g", str(pgid)], timeout=6).split())
    for pid in pids:
        blobs.append(run(["ps", "-Eo", "command=", "-p", pid], timeout=5))  # -E: env + command
    joined = "\n".join(blobs)
    if "--channels" in joined or "plugin:discord" in joined:
        return True
    return any(m.group(1) for m in re.finditer(r"DISCORD_BOT_TOKEN=(\S*)", joined))


def protect(ag, session, pane_map):
    """Reason this agent must not move, or ''. Conservative: unsure -> protect."""
    if ag["pane"] == SELF_PANE:
        return "runs /herdr-up"
    if ag["status"] in ("working", "blocked"):
        return f"{ag['status']} (busy / waiting on Nat)"
    if any(k in ag["name"].lower() for k in NEVER):
        return "nat-oracle / laris-team"
    side = [p for p in pane_map.get(ag["ws"], []) if p.get("pane_id") != ag["pane"]]
    if side:
        return f"space has a second pane ({side[0].get('pane_id')})"
    if has_channels(session, ag["pane"]):
        return "Discord body (comes back deaf)"
    return ""


def classify(local, scrum, cap, named):
    """Pure: decide up/down/wait from already-measured agents. Each agent dict needs
    calls, guard, name. Returns (up_move, up_wait, down, held)."""
    def hit(a):
        return a["name"] in named or any(n in a["name"] for n in named)

    if named:
        up = [a for a in scrum if not a["guard"] and hit(a)]
    else:
        up = [a for a in scrum if not a["guard"] and a["calls"] > 0]
    up.sort(key=lambda a: a["calls"], reverse=True)

    warm_local = [a for a in local if a["calls"] > 0]
    seats = max(0, cap - len(warm_local))           # warm Local agents keep their seats
    up_move, up_wait = up[:seats], up[seats:]

    down = [a for a in local if not a["guard"] and a["calls"] == 0]
    held = [a for a in (local + scrum) if a["guard"]]
    return up_move, up_wait, down, held


def claim_held():
    try:
        return sorted(f for f in os.listdir(CLAIM_DIR) if not f.startswith("."))
    except FileNotFoundError:
        return []


def main():
    args = sys.argv[1:]
    go = "--go" in args
    stale, cap = 120, 5
    drop = set()
    for i, a in enumerate(args):
        if a == "--stale" and i + 1 < len(args):
            stale = int(args[i + 1]); drop.add(args[i + 1])
        if a == "--cap" and i + 1 < len(args):
            cap = int(args[i + 1]); drop.add(args[i + 1])
    named = [a for a in args if not a.startswith("--") and a not in drop]

    cut = dt.datetime.now(dt.timezone.utc) - dt.timedelta(minutes=stale)

    local = agents(UP_SESSION)
    scrum = agents(DOWN_SESSION)
    local_panes = panes(UP_SESSION)
    scrum_panes = panes(DOWN_SESSION)

    for a in local:
        a["calls"], a["last"] = activity(a["sid"], cut)
        a["guard"] = protect(a, UP_SESSION, local_panes)
    for a in scrum:
        a["calls"], a["last"] = activity(a["sid"], cut)
        a["guard"] = protect(a, DOWN_SESSION, scrum_panes)

    warm_local = [a for a in local if a["calls"] > 0]
    up_move, up_wait, down, _held = classify(local, scrum, cap, named)

    def row(a):
        return f"  {a['name'][:30]:30} {a['pane']:8} calls={a['calls']:<3} last={a['last'] or '-':5}"

    print(f"# /herdr-up — Local(={UP_SESSION}) ⇅ scrum(={DOWN_SESSION})  ·  stale={stale}m  cap={cap}")
    print(f"# Local now: {len(local)} agents ({len(warm_local)} warm)   scrum: {len(scrum)} agents\n")

    print(f"▲ UP to Local ({len(up_move)}):" + ("  (none active in scrum)" if not up_move else ""))
    for a in up_move:
        print(row(a) + "   why: active")
    if up_wait:
        print(f"  …{len(up_wait)} more active but the cap is full (time wins): " + ", ".join(a["name"][:20] for a in up_wait))

    print(f"\n▼ DOWN to scrum ({len(down)}):" + ("  (none quiet long enough)" if not down else ""))
    for a in down:
        print(row(a) + f"   why: quiet >= {stale}m")

    held = [a for a in (local + scrum) if a["guard"]]
    print(f"\n• stay ({len(held)} protected):")
    for a in sorted(held, key=lambda x: x["guard"]):
        print(f"  {a['name'][:30]:30} {a['pane']:8} [{('Local' if a in local else 'scrum')}]  {a['guard']}")

    print(f"\ncommands: {len(up_move)} up, {len(down)} down" + ("   (plan only — add --go to move)" if not go else ""))
    for a in up_move:
        print(f"  herdr-promote {a['ws']} --from {DOWN_SESSION} --to {UP_SESSION}   # up: {a['name']}")
    for a in down:
        print(f"  herdr-promote {a['ws']} --from {UP_SESSION} --to {DOWN_SESSION}   # down: {a['name']}")

    if not go:
        return 0

    # --- --go: move, one at a time, behind the claim file ---
    held_claims = claim_held()
    if held_claims:
        print(f"\n✗ another agent is moving (claim: {CLAIM_DIR}/{held_claims[0]}) — try again later", file=sys.stderr)
        return 2
    os.makedirs(CLAIM_DIR, exist_ok=True)
    claim = os.path.join(CLAIM_DIR, "herdr-up.claim")
    with open(claim, "w") as h:
        h.write(f"herdr-up pane={SELF_PANE} pid={os.getpid()}\n")
    try:
        for a in up_move:
            print(f"\n→ up {a['name']} ({a['ws']})")
            print(run(["herdr-promote", a["ws"], "--from", DOWN_SESSION, "--to", UP_SESSION]))
        for a in down:
            print(f"\n→ down {a['name']} ({a['ws']})")
            print(run(["herdr-promote", a["ws"], "--from", UP_SESSION, "--to", DOWN_SESSION]))
    finally:
        try:
            os.remove(claim)
        except OSError:
            pass
    print("\nafter a move: one process per id, set the agent name again, run scrum-board marks.py,")
    print("and tell Nat any permission mode that changed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
