# Soccer United — agent rules

A fast, fun, 90s-style top-down pixel soccer game for the browser, with
online multiplayer by room code. Everything (engine, renderer, physics,
animation, netcode) is written from scratch in this repo.

## Hard constraints
- **No external runtime libraries.** The game is plain ES modules + WebGL2
  (WebGL1 fallback optional). No three.js, no npm runtime deps, no CDN
  scripts. Tooling under `tools/` may use Node built-ins, Python (PIL/numpy),
  ffmpeg and Playwright, which are already installed.
- **No build step required to play**: `index.html` loads `src/main.js` as a
  module and runs from any static server (`node tools/qa/serve.mjs`).
- **Everything is rendered, not stamped**: players, ball, pitch, nets and
  shadows are produced procedurally by the engine and rasterized into a
  low-resolution pixel framebuffer (see `docs/design/`), not drawn from
  hand-made sprite sheets. Generated images/videos are *reference and data
  sources* (poses, proportions, palettes), never shipped as game sprites.
- **Source of truth for look**: `ref/soccer_ref.png` (320x256, 11 colours).
  Locked derived references live in `ref/locked/` once approved. Do not
  edit files in `ref/`.
- **Original game**: genre-inspired by 90s top-down soccer, but no names,
  logos, characters, UI, music or other assets of existing games. Player
  names are deliberately altered spellings of real mid-2000s national-team
  players (owner decision, D-CUP-1; data from `tools/data/import-pes5.mjs`),
  never the exact real names; ratings follow their real level. National-team
  kit colours are fine; no federation crests or brand marks.
- **Secrets**: `FAL_KEY` lives in the git-ignored `.env`. Never print, log,
  copy or commit it. It must never reach browser code.

## Layout
- `src/engine/` reusable engine (gl, render, light, physics, anim, ecs, input, audio, math)
- `src/game/` soccer rules, AI, teams, camera, HUD/menus
- `src/net/` signaling, WebRTC, state sync
- `server/` optional zero-dependency self-hosted signaling server
- `tools/` dev tools: `fal/` generation, `ref/` reference analysis,
  `anim/` video→pose→animation data, `qa/` serve/screenshot/perf/compare
- `data/` teams, animation clips, tuning
- `assets/gen/` raw fal outputs (reference only); `ref/locked/` approved refs
- `docs/research/`, `docs/design/`, `docs/tracking/`

## Tracking protocol (mandatory for every agent)
- Read `STATUS.md` first; it is the global state of the project.
- When you finish, append ONE entry to `docs/tracking/CHANGELOG.md`:
  `## <round>/<agent-label> — <date>` then bullets: what changed (files),
  why, how verified, open issues. Keep it factual.
- Record design/tech decisions with rationale in `docs/tracking/DECISIONS.md`.
- Do not rewrite other agents' changelog entries. Do not edit `STATUS.md`
  unless your prompt says you own it (the orchestrator owns it).
- Do not `git commit` or `git push`; the orchestrator commits between rounds.
- Only edit files inside the area your prompt assigns you. If you need a
  change elsewhere, write it under "open issues" in your changelog entry.

## fal (image/video generation)
- Use `node tools/fal/fal.mjs info <endpoint>` to read a model's live schema
  and price, then `node tools/fal/fal.mjs run <endpoint> --input '<json>'
  [--image key=path] --est <usd> --label <name> --out assets/gen/<topic>`.
- Every run is logged in `docs/tracking/fal-ledger.jsonl`; there is a spend
  cap. Prefer cheap models for exploration; never resubmit an ambiguous job.

## Verification
- Headless Chromium + Playwright are installed (`require('playwright')`).
  Use `tools/qa/` scripts for screenshots and perf; compare against `ref/`.
- Logic tests: `node --test` (no frameworks).
