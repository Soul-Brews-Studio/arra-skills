#!/usr/bin/env python3
"""Unit tests for /herdr-up's planning — pure logic only, no live herdr session touched.
Run: python3 -I tests/test_up.py   (exit 0 = all pass)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import up  # noqa: E402

PASS = FAIL = 0


def ok(name, cond):
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"  ok   {name}")
    else:
        FAIL += 1
        print(f"  FAIL {name}")


def A(name, calls=0, guard="", status="idle"):
    return {"name": name, "calls": calls, "guard": guard, "status": status,
            "pane": "wX:p1", "ws": "wX", "cwd": "", "sid": "", "last": ""}


# --- classify: the up/down/cap decision -------------------------------------
# scrum has 6 active agents, Local is empty, cap 5 -> 5 up, 1 waits (time wins).
scrum = [A(f"s{i}", calls=10 * (6 - i)) for i in range(6)]
up_move, up_wait, down, held = up.classify(local=[], scrum=scrum, cap=5, named=[])
ok("cap caps the up list at 5", len(up_move) == 5)
ok("the 6th active waits, not dropped", len(up_wait) == 1 and up_wait[0]["name"] == "s5")
ok("most active first", [a["name"] for a in up_move] == ["s0", "s1", "s2", "s3", "s4"])
ok("nothing goes down when Local is empty", down == [])

# warm agents already in Local keep their seats: 3 warm in Local, cap 5 -> only 2 seats.
local3 = [A("l0", calls=5), A("l1", calls=5), A("l2", calls=5)]
up_move, up_wait, down, held = up.classify(local=local3, scrum=scrum, cap=5, named=[])
ok("warm Local agents keep their seats (2 seats left)", len(up_move) == 2)
ok("no warm Local agent is sent down", down == [])

# a quiet Local agent (0 calls, not protected) goes down.
localq = [A("quiet", calls=0), A("warm", calls=8)]
up_move, up_wait, down, held = up.classify(local=localq, scrum=[], cap=5, named=[])
ok("a quiet Local agent goes down", [a["name"] for a in down] == ["quiet"])

# a guarded scrum agent never goes up even when active.
scrumg = [A("busy", calls=50, guard="working (busy / waiting on Nat)"), A("free", calls=10)]
up_move, _, _, held = up.classify(local=[], scrum=scrumg, cap=5, named=[])
ok("a guarded active agent does not go up", [a["name"] for a in up_move] == ["free"])
ok("the guarded agent is listed as held", any(a["name"] == "busy" for a in held))

# named: only the named agent goes up, even if others are more active.
up_move, _, _, _ = up.classify(local=[], scrum=scrum, cap=5, named=["s3"])
ok("named brings only that one up", [a["name"] for a in up_move] == ["s3"])

# named never overrides a guard.
scrumgn = [A("siang", calls=0, guard="Discord body (comes back deaf)")]
up_move, _, _, _ = up.classify(local=[], scrum=scrumgn, cap=5, named=["siang"])
ok("named cannot move a Discord body", up_move == [])

# --- protect: the never-move reasons ----------------------------------------
up.has_channels = lambda *a, **k: False   # keep every protect() test off live herdr
up.SELF_PANE = "w1:p1"
up.UP_SESSION = "local-sess"
self_ag = {**A("me"), "pane": "w1:p1", "ws": "w1"}
ok("the running pane is protected in Local", up.protect(self_ag, "local-sess", {}) == "runs /herdr-up")
ok("same pane id in scrum is NOT self (ids repeat across sessions)",
   up.protect({**self_ag, "calls": 9}, "scrum", {}) != "runs /herdr-up")
up.SELF_PANE = ""

ok("a working agent is protected", up.protect(A("w", status="working"), "s", {}).startswith("working"))
ok("a blocked/waiting agent is protected", up.protect(A("b", status="blocked"), "s", {}).startswith("blocked"))
ok("nat-oracle never moves", up.protect(A("nat-oracle"), "s", {}) == "nat-oracle / laris-team")
ok("laris-team never moves", up.protect(A("laris-team"), "s", {}) == "nat-oracle / laris-team")

# a space with a second pane is protected (the web-pane case) — short-circuits before has_channels.
sidecar = {"wX": [{"pane_id": "wX:p1"}, {"pane_id": "wX:p2"}]}
ok("a space with a second pane is protected", up.protect(A("web"), "s", sidecar).startswith("space has a second pane"))

# a clean agent reaches the Discord check; stub it so the test stays off live herdr.
ok("a clean idle agent is not protected", up.protect(A("clean"), "s", {"wX": [{"pane_id": "wX:p1"}]}) == "")

# --- broadcast filter: answering a ⌘J/⌘L or an agent line is not work -------
ok("⌘L line is a broadcast", up._is_broadcast("[⌘L from neo-oracle · nat@m5 → here] do X"))
ok("⌘J line is a broadcast", up._is_broadcast("[⌘J from nat@m5 → session] do X"))
ok("an agent relay (, AI]) is a broadcast", up._is_broadcast("[nat-oracle, AI] please mend"))
ok("an agent relay ((AI)) is a broadcast", up._is_broadcast("[blender-oracle (AI), m5 w4:p2] report"))
ok("a real Nat prompt is not a broadcast", not up._is_broadcast("add a t shortcut to the theme switcher"))
ok("a bracketed but non-AI line is not a broadcast", not up._is_broadcast("[note] remember to build first"))

print(f"\n{PASS} passed, {FAIL} failed")
sys.exit(1 if FAIL else 0)
