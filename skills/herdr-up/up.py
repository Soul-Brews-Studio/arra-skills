#!/usr/bin/env python3
"""/herdr-up — who works stands up in Local, who is quiet for long goes down to scrum.

Plan only by default (read-only). --go moves, one space at a time, behind a lock.

  up.py                 # the plan: who goes up, who goes down, and why
  up.py --go            # do it (lock-guarded; never a working/waiting agent)
  up.py <name>          # bring one agent of scrum up to Local now (plan; add --go to do it)
  up.py --stale 90      # minutes of quiet that sends a Local agent down (default 120 = 2h)
  up.py --cap 5         # most warm agents kept in Local (default 5; time wins over the cap)

Local = the herdr session the skill is run from (HERDR_SESSION, else from the socket path, else
`laris-co`); override with HERDR_UP_LOCAL. scrum = the session labelled "scrum projects".
It refuses --go when Local holds no agents (that is almost always the wrong session).

Activity = assistant tool calls in the last <stale> minutes, read from the transcript (never
herdr's `idle`, a broadcast wakes everybody), counted ONLY in turns whose prompt is not a
⌘J/⌘L broadcast and not a line from another agent — answering a broadcast is not work.
"""
import datetime as dt
import glob
import json
import os
import re
import subprocess
import sys
import time

SELF_PANE = os.environ.get("HERDR_PANE_ID", "")            # the pane running this skill — never moved
ENV = {k: v for k, v in os.environ.items() if k not in ("HERDR_PANE_ID", "HERDR_SOCKET_PATH")}


def resolve_local():
    """The Local session: the running pane's session, else socket-derived, else laris-co."""
    if os.environ.get("HERDR_UP_LOCAL"):
        return os.environ["HERDR_UP_LOCAL"]
    if os.environ.get("HERDR_SESSION"):
        return os.environ["HERDR_SESSION"]
    m = re.search(r"/sessions/([^/]+)/herdr\.sock", os.environ.get("HERDR_SOCKET_PATH", ""))
    return m.group(1) if m else "laris-co"


UP_SESSION = resolve_local()                               # "Local"
DOWN_SESSION = os.environ.get("HERDR_UP_SCRUM", "scrum")    # "scrum projects"
NEVER = {"nat-oracle", "nat oracle", "laris-team", "laris-co"}
CLAIM_DIR = "/opt/tmp/the-one/now"
LOCK = os.path.join(CLAIM_DIR, "herdr-move.lock")          # our own lock, not the DOER/DONE log files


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


def _text(d):
    m = d.get("message") or {}
    c = m.get("content")
    if isinstance(c, str):
        return c
    if isinstance(c, list):
        return " ".join(p.get("text", "") for p in c if isinstance(p, dict) and p.get("type") == "text")
    return ""


def _is_broadcast(text):
    """A ⌘J/⌘L broadcast, or a line from another agent — answering it is not work."""
    head = text[:200]
    s = head.lstrip()
    if not s.startswith("["):
        return False
    return "\u2318" in head or ", AI]" in head or "(AI)" in head or "(ai)" in head.lower()


def _has_tool_use(d):
    c = (d.get("message") or {}).get("content")
    return isinstance(c, list) and any(isinstance(p, dict) and p.get("type") == "tool_use" for p in c)


def activity(sid, cut):
    """(real tool calls since cut, last-call local HH:MM) from the transcript. Read only.

    A turn is driven by its latest user prompt; a ⌘J/⌘L broadcast or an agent line does not count.
    """
    if not sid:
        return 0, ""
    n, last = 0, ""
    for f in glob.glob(os.path.expanduser(f"~/.claude/projects/*/{sid}.jsonl")):
        try:
            with open(f, "rb") as h:
                if os.path.getsize(f) > 25_000_000:
                    h.seek(os.path.getsize(f) - 25_000_000)
                    h.readline()
                broadcast = False
                for line in h:
                    try:
                        d = json.loads(line)
                    except Exception:
                        continue
                    typ = d.get("type")
                    if typ == "user":
                        broadcast = _is_broadcast(_text(d))
                    elif typ == "assistant" and _has_tool_use(d) and not broadcast:
                        t = d.get("timestamp", "")
                        if t and dt.datetime.fromisoformat(t.replace("Z", "+00:00")) > cut:
                            n += 1
                            last = t
        except Exception:
            continue
    loc = dt.datetime.fromisoformat(last.replace("Z", "+00:00")).astimezone().strftime("%H:%M") if last else ""
    return n, loc


def _proc_blob(session, pane):
    """The cmdline + env of every process in the pane's foreground group, joined. '' on failure."""
    try:
        info = (json.loads(run(["herdr", "--session", session, "pane", "process-info", "--pane", pane]))
                .get("result") or {}).get("process_info") or {}
    except Exception:
        return ""
    pgid = info.get("foreground_process_group_id")
    blobs = [p.get("cmdline", "") for p in (info.get("foreground_processes") or [])]
    pids = set()
    if pgid:
        pids.add(str(pgid))
        pids.update(run(["pgrep", "-g", str(pgid)], timeout=6).split())
    for pid in pids:
        blobs.append(run(["ps", "-Eo", "command=", "-p", pid], timeout=5))  # -E: env + command
    return "\n".join(blobs)


def has_channels(session, pane):
    """True when the agent is a Discord body (--channels / DISCORD_BOT_TOKEN): it comes back deaf."""
    joined = _proc_blob(session, pane)
    if "--channels" in joined or "plugin:discord" in joined:
        return True
    return any(m.group(1) for m in re.finditer(r"DISCORD_BOT_TOKEN=(\S*)", joined))


def perm_mode(session, pane):
    """The agent's permission mode from its claude argv: bypass / a named mode / default."""
    joined = _proc_blob(session, pane)
    if "--dangerously-skip-permissions" in joined:
        return "bypass (--dangerously-skip-permissions)"
    m = re.search(r"--permission-mode[= ](\S+)", joined)
    return m.group(1) if m else "default"


def protect(ag, session, pane_map):
    """Reason this agent must not move, or ''. Conservative: unsure -> protect.

    Pane ids repeat across sessions, so the self-guard only applies in Local (the running session);
    SELF_PANE could otherwise collide with a same-numbered pane in scrum.
    """
    if any(k in ag["name"].lower() for k in NEVER):
        return "nat-oracle / laris-team"
    if ag["pane"] == SELF_PANE and session == UP_SESSION:
        return "runs /herdr-up"
    if ag["status"] in ("working", "blocked"):
        return f"{ag['status']} (busy / waiting on Nat)"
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

    held = [a for a in (local + scrum) if a["guard"]]

    if named:
        # a name Nat gives goes up whatever the cap, and nobody is sent down in the same run.
        up_move = [a for a in scrum if not a["guard"] and hit(a)]
        up_move.sort(key=lambda a: a["calls"], reverse=True)
        return up_move, [], [], held

    up = [a for a in scrum if not a["guard"] and a["calls"] > 0]
    up.sort(key=lambda a: a["calls"], reverse=True)
    warm_local = [a for a in local if a["calls"] > 0]
    seats = max(0, cap - len(warm_local))           # warm Local agents keep their seats
    up_move, up_wait = up[:seats], up[seats:]
    down = [a for a in local if not a["guard"] and a["calls"] == 0]
    return up_move, up_wait, down, held


def lock_alive():
    """True when another herdr-up move holds the lock and its process is still alive."""
    try:
        parts = open(LOCK).read().split()
    except FileNotFoundError:
        return False
    try:
        pid = int(parts[parts.index("pid") + 1])
    except Exception:
        return True                                  # malformed -> treat as held (safe)
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False                                 # stale, ours to take


def promote(ws, src, dst):
    """Run herdr-promote with a long timeout — it ends the agent then resumes it, which can take
    well over 15 s. NEVER kill it mid-move. Returns (returncode, combined output)."""
    try:
        r = subprocess.run(["herdr-promote", ws, "--from", src, "--to", dst],
                           env=ENV, capture_output=True, text=True, timeout=600)
        return r.returncode, (r.stdout or "") + (r.stderr or "")
    except subprocess.TimeoutExpired:
        return 124, "herdr-promote did not return within 600 s"
    except Exception as e:  # noqa: BLE001
        return 1, str(e)


def wait_resumed(session, sid, secs=120, poll=3):
    """Poll the target session until the id is really there (one process, agent_session set).
    Returns the agent dict, or None if it never appears (the move was cut off / failed)."""
    end = time.monotonic() + secs
    while True:
        for a in agents(session):
            if a["sid"] == sid:
                return a
        if time.monotonic() >= end:
            return None
        time.sleep(poll)


def do_move(a, src, dst):
    """Move one space; confirm the id really resumed in dst, then rename + report perm before→after.
    Returns False to STOP the whole run (a move that errored or was never confirmed)."""
    before = perm_mode(src, a["pane"])
    print(f"\n→ {a['name']} ({a['ws']}): {src} → {dst}   permission mode before: {before}")
    rc, out = promote(a["ws"], src, dst)          # long timeout: never killed mid-resume
    for line in (out.strip().splitlines()[-3:] if out.strip() else []):
        print(f"    {line}")
    resume = (f"maw herdr ticket open {a['cwd']} --repo {a['cwd']} "
              f"--session {dst} --session-id {a['sid']}")
    if rc != 0:
        print(f"  ✗ herdr-promote exited {rc} — STOP. Resume by hand:\n    {resume}", file=sys.stderr)
        return False
    moved = wait_resumed(dst, a["sid"])           # wait until the id is REALLY there
    if not moved:
        print(f"  ✗ id {a['sid']} not in {dst} within 120 s — the move may have been cut off. STOP.\n"
              f"    {resume}", file=sys.stderr)
        return False
    run(["herdr", "--session", dst, "agent", "rename", moved["pane"], a["name"]])  # resume clears the name
    after = perm_mode(dst, moved["pane"])
    flag = "  ⚠ changed — tell Nat" if before != after else ""
    print(f"  ✓ {a['name']} at {moved['pane']} in {dst}, name set.  "
          f"permission mode: {before} → {after}{flag}")
    return True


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
    up_move, up_wait, down, held = classify(local, scrum, cap, named)

    def row(a):
        return f"  {a['name'][:30]:30} {a['pane']:8} calls={a['calls']:<3} last={a['last'] or '-':5}"

    print(f"# /herdr-up — Local(={UP_SESSION}) ⇅ scrum(={DOWN_SESSION})  ·  stale={stale}m  cap={cap}")
    print(f"# Local now: {len(local)} agents ({len(warm_local)} warm)   scrum: {len(scrum)} agents")
    empty_local = not local
    if empty_local:
        print(f"# ⚠ Local session {UP_SESSION!r} holds 0 agents — likely the WRONG session. "
              f"Set HERDR_UP_LOCAL to the real Local (e.g. laris-co).")
    print()

    print(f"▲ UP to Local ({len(up_move)}):" + ("  (none active in scrum)" if not up_move else ""))
    for a in up_move:
        print(row(a) + "   why: active")
    if up_wait:
        print(f"  …{len(up_wait)} more active but the cap is full (time wins): " + ", ".join(a["name"][:20] for a in up_wait))

    print(f"\n▼ DOWN to scrum ({len(down)}):" + ("  (none quiet long enough)" if not down else ""))
    for a in down:
        print(row(a) + f"   why: quiet >= {stale}m")

    print(f"\n• stay ({len(held)} protected):")
    for a in sorted(held, key=lambda x: x["guard"]):
        where = "Local" if a in local else "scrum"
        print(f"  {a['name'][:30]:30} {a['pane']:8} [{where}]  {a['guard']}")

    print(f"\ncommands: {len(up_move)} up, {len(down)} down" + ("   (plan only — add --go to move)" if not go else ""))
    for a in up_move:
        print(f"  herdr-promote {a['ws']} --from {DOWN_SESSION} --to {UP_SESSION}   # up: {a['name']}")
    for a in down:
        print(f"  herdr-promote {a['ws']} --from {UP_SESSION} --to {DOWN_SESSION}   # down: {a['name']}")

    if not go:
        return 0

    # --- --go: move each space, confirm the id really resumed, STOP at the first that is not ---
    if empty_local:
        print(f"\n✗ refusing --go: Local session {UP_SESSION!r} holds 0 agents (wrong session).", file=sys.stderr)
        return 2
    if lock_alive():
        print(f"\n✗ another agent is moving (lock: {LOCK}) — try again later", file=sys.stderr)
        return 2
    os.makedirs(CLAIM_DIR, exist_ok=True)
    with open(LOCK, "w") as h:
        h.write(f"pid {os.getpid()} pane {SELF_PANE} "
                f"at {dt.datetime.now().astimezone().strftime('%Y-%m-%d %H:%M:%S')}\n")

    moved_any = False
    try:
        for a in up_move:
            if not do_move(a, DOWN_SESSION, UP_SESSION):
                return 1
            moved_any = True
        for a in down:
            if not do_move(a, UP_SESSION, DOWN_SESSION):
                return 1
            moved_any = True
    finally:
        try:
            os.remove(LOCK)
        except OSError:
            pass
    if moved_any:
        print("\ndone. Now run the sidebar mark: python3 ~/.local/share/scrum-board/marks.py")
    return 0


if __name__ == "__main__":
    sys.exit(main())
