# STATUS — Soccer United (owned by orchestrator)

_Last updated: 2026-12-06 — B2 done (224 pass / 0 fail / 4 todo); B3 running_

## Goal
Browser 90s-style top-down pixel soccer, own WebGL engine (no libraries),
procedural pixel rendering with real lighting/shadows, fast & fun gameplay,
online multiplayer by room code on a free backend.

## Phase plan
| Phase | State |
|---|---|
| 0. Setup (repo layout, fal tool, tracking) | done |
| 1. Research (games, mechanics, WebGL, netcode, team colours, ref analysis) | done — build contract: `docs/research/SYNTHESIS.md` |
| 2. Reference & design (fal refs, animation videos → pose data, locked spec) | done — entry point `docs/design/DESIGN.md`; rig `data/anim/_rig.json`; 15 clips in `data/anim/`; fal spend $10.95/$30 |
| 3. Build rounds (builders → critics → fix), repeated | B1 done (report `docs/tracking/rounds/B1/B1.md`); B1, B2 done (reports `docs/tracking/rounds/B*/`); ref scene 99.53% exact, sprites 83%/IoU 0.878, goal 98.9%; fun + net core pass. B3 running: b3-front (match integration, S7 camera/HUD/menus/audio/replay) ‖ b3-net (S8b rooms/WebRTC, sim alloc, balance) |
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
- **The build contract is `docs/research/SYNTHESIS.md`** (style spec §2, gameplay §3, architecture §4, netcode §5, tools §6, fal plan §7, streams §8).
- Workflow D (design): fal references I1–I9, animation videos V1–V13 → data/anim clips, docs/design/DESIGN.md, ref/locked/.
- Workflow B1 (build): S0 contracts → S1 GL core + pitch ‖ S5 physics → S9 QA (refscene scorer) → critics → fixes.

## Carry-over gaps from research critic (docs/research/critic-r1.md)
- Goal shadow length vs player shadows: one sun doesn't fit both; tune `goalShadowScale` (style critic).
- Controlled-player marker / P1-P2 indicator design missing → design I8.
- Rig rest height 13.2 rp vs 12-row poses → fit sizes.
- Snapshot lacks half/attack-direction → add in S8a.
- Touch control layout, stamina effect, audio parameters unspecified → S7/S6.

## Open issues / blockers
- B1 carry-overs: apply 110 m pitch (D-ORC-4), alloc slack 8 B (D-ORC-5), `match` scene for perf, CONTACT→EVENT mapping, motion-critic notes (lean, foot skate, no backswing, short arms).
