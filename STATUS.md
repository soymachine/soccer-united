# STATUS — Soccer United (owned by orchestrator)

_Last updated: 2026-12-06 — Round 0 (setup)_

## Goal
Browser 90s-style top-down pixel soccer, own WebGL engine (no libraries),
procedural pixel rendering with real lighting/shadows, fast & fun gameplay,
online multiplayer by room code on a free backend.

## Phase plan
| Phase | State |
|---|---|
| 0. Setup (repo layout, fal tool, tracking) | done |
| 1. Research (games, mechanics, WebGL, netcode, team colours, ref analysis) | pending |
| 2. Reference & design (fal refs, animation videos → pose data, locked spec) | pending |
| 3. Build rounds (builders → critics → fix), repeated | pending |
| 4. Polish, deploy notes, final report | pending |

## Key facts
- Reference: `ref/soccer_ref.png` 320x256, indexed, 11 colours:
  grass (112,144,0) (144,144,0) (96,144,0); white (240,240,240);
  dark green shadow (0,48,0); grey (144,144,144); black (0,0,0);
  red (240,0,0); orange/skin (240,112,16); brown (160,64,0); dark (112,32,16).
- fal access: key in `.env` (verified with a live request). Tool:
  `tools/fal/fal.mjs`, ledger `docs/tracking/fal-ledger.jsonl`, cap $30.
- Network allowed: fal hosts, fal.media, wikipedia, mobygames, 0.peerjs.com,
  package registries. Web search works.

## Current round
Round 0 complete. Next: research workflow.

## Open issues / blockers
- none
