---
name: herdr-up
description: "Who works stands up in Local, who is quiet for long goes down to scrum. Reads each agent's real activity (assistant tool calls in the last 2 hours, from its transcript — never herdr's idle, a broadcast wakes everybody), then plans: active scrum agents go up to Local (most active first, max 5 warm), Local agents quiet for 2h+ go down to scrum. Never moves a working or waiting agent, a Discord body, nat-oracle/laris-team, the pane that runs it, or a space with a second running pane. Plan only unless --go, which moves one space at a time behind a claim file. Use when Nat says 'herdr up', '/herdr-up', 'stand up the active ones', 'who works goes to Local', 'ยกตัวที่ทำงานขึ้น', 'ตัวเงียบลง scrum', 'all up if stale long move later'. Do NOT use to order spaces by talk (/herdr-rank), park a space (/herdr-sleep), the 4-column board (/herdr-kanban), or give a team its own session (/herdr-promote)."
argument-hint: "[<agent-name> ...] [--go] [--stale <min>] [--cap <n>]"
---

# /herdr-up — who works stands in Local, who is quiet for long goes to scrum

> Nat, 1 January 2027: *"if active on top if less active go scrum"*, then *"all up if stale long move later so make a skill"*, then *"max 5 for each session"*.

```bash
R=~/.claude/skills/herdr-up/up.py
python3 -I $R                 # the plan only: who goes up, who goes down, and why (read-only)
python3 -I $R --go            # do it — one space at a time, behind the claim file
python3 -I $R siang-oracle    # bring one named agent of scrum up now (plan; add --go to move)
python3 -I $R --stale 90      # 90 min of quiet sends a Local agent down (default 120 = 2h)
python3 -I $R --cap 5         # most warm agents kept in Local (default 5; time wins over the cap)
```

## What it does

- **Local** = the herdr session the skill is **run from** (`HERDR_SESSION`, else derived from the socket
  path, else `laris-co`). On m5 the "Local" group in the sidebar is session **`laris-co`**, not `default`
  (which is empty). It **refuses `--go` when Local holds no agents** — that is almost always the wrong session.
- **scrum** = the session labelled "scrum projects" (session `scrum`).
- Override with `HERDR_UP_LOCAL` / `HERDR_UP_SCRUM` for a scratch test.

**Up:** an agent of scrum that has worked in the last `--stale` minutes (a real tool call, not a
wake), or one Nat names. Most active first.
**Down:** an agent of Local that has been quiet the whole window (no tool call), and is not protected.
**Cap:** at most `--cap` warm agents in Local. Warm agents already there keep their seats; with more warm
ones than seats, the time wins — it says so and moves nobody who is still warm.

## How activity is measured

From the agent's **transcript**, not herdr's `idle` — a `⌘J`/`⌘L` broadcast wakes every session at once, so
`idle` lies. The count is **assistant `tool_use` events in the last `--stale` minutes**, but **only in turns
whose prompt is not a broadcast** (`[⌘J …`, `[⌘L …`) **and not a line from another agent** (`[name, AI]`,
`[name (AI) …]`). Answering a broadcast is not work — an agent that only replied to a ⌘L does not stand up.

## Never moved (protected)

| who | why |
|---|---|
| a `working` or `blocked` agent | it is busy, or waiting on Nat — moving it kills the turn |
| a Discord body (`--channels` / a non-empty `DISCORD_BOT_TOKEN`) | it comes back **deaf** after a resume |
| `nat-oracle`, `laris-team` | the fleet's own anchors |
| the pane running `/herdr-up` (`$HERDR_PANE_ID`) | it cannot move itself |
| a space with a **second pane** | a running program lives there (a dev server, a web like People's :4795) |

Unsure → protect. The plan lists every protected agent with its reason.

## Moving (`--go`)

- Each move is `herdr-promote <ws> --from <src> --to <dst>`, **one at a time** (which ends the agent, waits
  until its id is gone, and resumes it in the target with the same id — see [/herdr-promote](../herdr-promote/SKILL.md)).
  That ends-then-resumes can take **well over 15 s**, so the move runs with a **600 s timeout** and is never killed
  mid-resume (`promote` in `up.py`).
- **Confirm, then continue.** After each promote it checks the exit code and then **waits until the id is really
  back in the target** (`wait_resumed` — one process, `agent_session` set). If the move errored or the id never
  appears, it **STOPS at that move** and prints the id and the exact `maw herdr ticket open …` line to resume it
  by hand — it does not move on and leave an agent ended.
- **Name + permission mode.** Only once the id is confirmed does it set the agent name again (a resume clears it)
  and print the **permission mode before → after** (a resume can drop `--dangerously-skip-permissions`); it flags
  a change for Nat.
- `--go` **refuses** when another agent is already moving: its **own lock** `/opt/tmp/the-one/now/herdr-move.lock`
  (pid + time; a dead pid is stale and taken). It does not read the other DOER/DONE log files in that folder.
  It also refuses when Local holds no agents.
- After a move: one process per id, **set the agent name again** (a resume clears it), run the sidebar mark
  (`~/.local/share/scrum-board/marks.py`), and **tell Nat any permission mode that changed** (a resume may drop
  `--dangerously-skip-permissions`).
- On m5, `herdr-promote`/`herdr-move` has ended agents without resuming them — recover by hand with
  `maw herdr ticket open <checkout> --session <to> --session-id <id>` per id.

## Test

`python3 -I tests/test_up.py` — 18 checks of the planning logic (cap, seats, up/down, every protect reason) on
synthetic agents. It touches **no live herdr session**: the rule is to test only on throwaway agents
(set `HERDR_UP_SCRUM`/`HERDR_UP_LOCAL` to a scratch session), never on live ones.

## Neighbours (looked at before writing — no overlap)

| skill | what it does | vs /herdr-up |
|---|---|---|
| `/herdr-rank` | orders spaces by chat turns, adds medals | ranks inside one session; does not move between sessions |
| `/herdr-sleep` | parks a space with a way back | removes a space; /herdr-up moves it to another session live |
| `/herdr-kanban` | 4 columns, a WIP limit | a board; does not move anything |
| `/herdr-promote` | gives a team/space its own session | the mover /herdr-up calls, one space at a time |

fleet-oracle's `herdr-view` (fleet-oracle#21) is a viewer built beside this — no overlap.
