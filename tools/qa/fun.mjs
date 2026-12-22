#!/usr/bin/env node
// fun.mjs — headless AI-vs-AI "fun" acceptance (SYNTHESIS §3.6).
//
//   node tools/qa/fun.mjs [--matches 20] [--seed0 1] [--half 150] [--difficulty normal]
//                         [--pairs ENG-FRA,...|all] [--round scratch] (U6-fix: default was B2) [--out FILE.md] [--json FILE]
//                         [--quiet] [--set ai.carrier.passMax_m=60 ...] [--pitch classic|medium|large|huge|<scale>]
//                         [--tactics auto|equilibrado] [--offside on|off]
//
// U5: by default both CPU sides get their automatic tactic (tactics.autoTactic) and the offside
// law is on; --tactics equilibrado plays EQUILIBRADO v EQUILIBRADO. Reports offsides and stamina at 90'.
//
// --pitch (U2) plays every match on that pitch size (pitch.js PITCH_PRESETS; default: the
// active profile = large 4/3). The ai.json pitchScaling keys follow it (ai/scale.js).
//
// --set path=value (U1-ai-space) overrides one tuning value of the loaded T for this run (value
// parsed as JSON, else a string), e.g. --set gameplay.kicks.pass.v0Max_mps=26; repeatable.
//
// Runs N seeded matches with no humans at max speed (Node only, the real
// src/game/sim.js step) and measures, per match and in total:
//   goals, shots, shots on target, shot accuracy, keeper saves / save rate,
//   possession swings, passes attempted / completed, ball time in each third,
//   set pieces by kind, restart dead time (median / max), stuck states
//   (> 8 s with the ball not moving outside goal/half-time), longest open-play
//   gap without a shot, home/away goal split, AI and step cost per tick; U3: fouls, yellow
//   cards, red cards (incl. second yellows) and send-offs per match (fun checks 4–10 fouls,
//   1–3 yellows, 0.05–0.2 reds; reported, no exit code). U4: foul stoppage time (foul whistle →
//   open play: the staged 'foul' / 'sendoff' / 'reset' phases + the free kick wait) per class
//   (no card / yellow / red: n, median, max) and per match; those phases are not "stuck".
// It then checks the §3.6 acceptance:
//   2–8 goals/match, 0 stuck states, median restart dead time ≤ 3 s,
//   ≥ 1 shot per 25 s of play, keeper save rate 45–75 % (U1: was 70 %).
// Fun check beside it (does not change the exit code): each team ≥ 2 shots
// in every match (one-sided matches, B2 fun critic).
// U1-ai-space delivery metrics (reported, no gate): deliveries (ground passes, CPU long balls,
// crosses, keeper throws, throw-ins) and their completion, average length of a completed
// delivery (kick spot → team-mate's touch), long passes (completed ≥ 30 m) and attempts,
// switches of play (completed, ≥ 25 m across), crosses and cross completion.
// Writes JSON + markdown (default docs/tracking/rounds/<round>/fun.{md,json}).
// Exit code 1 if the acceptance fails (handy for CI-like loops).
//
// Matches pair teams from data/teams.json deterministically: matches 2n and
// 2n+1 are the same pair with home (team 0) and away swapped, so index-order
// bias shows up in the home/away split. The metrics module is pure (runFunMatch) so tests can
// reuse it on short matches.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);

const { makeTuning } = await imp('src/game/tuning.js');
const { attachFormations, matchSetup } = await imp('src/game/teams.js');
const { createMatch } = await imp('src/game/state.js');
const { attachTactics } = await imp('src/game/tactics.js');
const { createSim } = await imp('src/game/sim.js');
const PITCH = await imp('src/game/pitch.js');   // namespace: live bindings (U2 pitch presets)
const { pitchPreset } = PITCH;
const { attackGoalY } = await imp('src/game/common.js');

const RESTARTS = new Set(['kickoff', 'throw', 'corner', 'goalkick', 'freekick', 'penalty']);
const PASS_TYPES = new Set(['pass', 'gkthrow', 'throwin']);
// U1-ai-space: every deliberate delivery to a team-mate (ground pass, CPU long ball 'lob', cross,
// keeper throw, throw-in) for the pass-length / long-ball / switch-of-play metrics
const DELIVERY_TYPES = new Set(['pass', 'lob', 'cross', 'gkthrow', 'throwin']);
const LONG_PASS_M = 30;        // a completed delivery of ≥ 30 m is a "long pass"
const SWITCH_M = 25;           // … and one that moves the ball ≥ 25 m across the pitch a "switch of play"
const STUCK_S = 8;

/** Tuning + teams from disk (fresh objects). */
function deepMerge(a, b) {
  for (const k of Object.keys(b)) {
    if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object') deepMerge(a[k], b[k]);
    else a[k] = b[k];
  }
  return a;
}
export function loadAll(options = {}) {
  const raw = {};
  for (const n of ['render', 'gameplay', 'ai', 'camera', 'anim']) raw[n] = readJson(`data/tuning/${n}.json`);
  // U6-fix-game: SU_TUNE_PATCH='{"gameplay":{"ball":{"gravity_mps2":11}}}' deep-merges into the tuning
  // (bisecting / A-B runs without editing the shared data files; worker threads inherit the env)
  if (process.env.SU_TUNE_PATCH) deepMerge(raw, JSON.parse(process.env.SU_TUNE_PATCH));
  const T = makeTuning(raw, options);
  attachFormations(T, readJson('data/formations.json'));
  attachTactics(T, process.env.SU_TACTICS_FILE ? JSON.parse(fs.readFileSync(process.env.SU_TACTICS_FILE, 'utf8')) : readJson('data/tactics.json'));   // U6-fix: A-B a tactics file            // U5
  return { T, teams: readJson('data/teams.json') };
}

/**
 * Deterministic team pair for match k: tiers mixed; matches 2n and 2n+1 play
 * the same two teams with home/away swapped, so any index-order (team 0 vs
 * team 1) bias shows up directly in the home/away goal split.
 */
export function pairFor(teams, k) {
  const list = teams.teams, n = k >> 1;
  const a = (n * 7) % list.length;
  let b = (n * 11 + 5) % list.length;
  if (b === a) b = (b + 1) % list.length;
  return k % 2 === 0 ? [list[a].code, list[b].code] : [list[b].code, list[a].code];
}

/**
 * Run one AI-vs-AI match and collect the fun metrics.
 * @param {object} T tuning
 * @param {object} teams teams.json
 * @param {object} o { seed, home, away, halfLength_s, profile }
 */
export function runFunMatch(T, teams, o) {
  // U5: CPU sides get their automatic tactic (o.tactics 'auto', default) or the given ones; o.offside (default on)
  const auto = (o.tactics ?? 'auto') === 'auto';
  const setup = matchSetup(teams, { seed: o.seed, home: o.home, away: o.away, halfLength_s: o.halfLength_s, humans: [null, null], pitchScale: o.pitchScale,
    T, auto: auto ? [true, true] : null, tactics: Array.isArray(o.tactics) ? o.tactics : null, duties: o.duties ?? null,
    formations: o.formations ?? undefined, lineups: o.lineups ?? null, offside: o.offside ?? true, difficulty: o.difficulty,
    insts: o.insts ?? null, zones: o.zones ?? null, ball: o.ball ?? null, sim: !!o.sim, cpuPlan: o.cpuPlan });   // U66: zones; U6: per-slot instructions, ball options; U26: SIMULATION
  const st = createMatch(setup);
  if (o.onSetup) o.onSetup(st, setup);
  const sim = createSim(T), dt = sim.dt, inputs = [null, null];
  let aiMs = 0;
  const aiHist = new Uint32Array(64);          // AI ms per tick histogram, 0.01 ms buckets (p99)
  if (o.profile) {
    const think = sim.ai;
    sim.ai = (c, s) => {
      const t0 = performance.now(); think(c, s); const d = performance.now() - t0;
      aiMs += d; aiHist[Math.min(63, Math.floor(d * 100))]++;
    };
  }
  const m = {
    seed: o.seed, home: o.home, away: o.away, score: [0, 0], goals: 0,
    shots: [0, 0], onTarget: [0, 0], saves: [0, 0], savesEv: 0,
    swings: 0, passes: 0, passesOk: 0, thirds: [0, 0, 0], possT: [0, 0],
    setPieces: { kickoff: 0, throw: 0, corner: 0, goalkick: 0, freekick: 0, penalty: 0 },
    deliveries: 0, deliveriesOk: 0, passLenSum: 0, longOk: 0, longAll: 0, switches: 0, crosses: 0, crossesOk: 0,
    dead: [], foulStop: [], stuck: 0, stuckMax: 0, longestNoShot: 0, playS: 0, fouls: 0, cards: 0,
    stepMs: 0, aiMsPerTick: 0, ticks: 0,
  };
  let lastPossTeam = -1, pendingPass = -1, phaseStart = 0, lastShotT = 0, stillT = 0;
  let foulT0 = -1, foulCard = 0;                        // U4: staged foul in progress (tick of the whistle, card class)
  // delivery in flight (U1-ai-space): team, kind (cross?), kick spot; resolved by the next touch.
  // A header / volley / shot of the same team counts as reaching a team-mate (aerial balls).
  let dTeam = -1, dCross = false, dx0 = 0, dy0 = 0;
  const endDelivery = (ok, x, y) => {
    const d = Math.hypot(x - dx0, y - dy0);
    if (d >= LONG_PASS_M) m.longAll++;
    if (ok) {
      m.deliveriesOk++; m.passLenSum += d;
      if (d >= LONG_PASS_M) m.longOk++;
      if (Math.abs(x - dx0) >= SWITCH_M) m.switches++;
      if (dCross) m.crossesOk++;
    }
    dTeam = -1;
  };
  let lx = st.ball.x, ly = st.ball.y, lz = st.ball.z;
  const t0 = performance.now();
  let guard = 0;
  while (st.phase !== 'end' && guard++ < 400000) {
    const prevPhase = st.phase;
    const evs = sim.step(st, inputs);
    if (o.onTick) o.onTick(st, evs, sim);
    for (const e of evs) {
      if (e.kind === 'foul') { foulT0 = st.tick; foulCard = 0; }
      if (e.kind === 'card' && foulT0 >= 0) foulCard = e.color === 'red' ? 2 : 1;
      if (e.kind === 'phase') {
        if (RESTARTS.has(e.prev) && e.phase === 'play') m.dead.push((st.tick - phaseStart) * dt);
        if (e.phase === 'play' && foulT0 >= 0) { m.foulStop.push([foulCard, (st.tick - foulT0) * dt]); foulT0 = -1; }
        if (RESTARTS.has(e.phase)) { phaseStart = st.tick; m.setPieces[e.phase]++; }
      } else if (e.kind === 'kick') {
        pendingPass = -1;                                   // any new kick ends the previous pass
        if (PASS_TYPES.has(e.type)) { m.passes++; pendingPass = e.team; }
        const kp = st.players[e.by];
        if (dTeam >= 0) endDelivery(e.team === dTeam, kp.x, kp.y);
        if (DELIVERY_TYPES.has(e.type)) {
          m.deliveries++; dTeam = e.team; dCross = e.type === 'cross'; dx0 = kp.x; dy0 = kp.y;
          if (dCross) m.crosses++;
        }
      } else if (e.kind === 'out' || e.kind === 'goal' || e.kind === 'foul') {
        pendingPass = -1;
        if (dTeam >= 0) endDelivery(false, st.ball.x, st.ball.y);
      }
      if (e.kind === 'save') m.savesEv++;
      else if (e.kind === 'card') m.cards++;
    }
    const b = st.ball;
    if (b.owner >= 0) {
      const t = st.players[b.owner].team;
      if (pendingPass >= 0) { if (t === pendingPass) m.passesOk++; pendingPass = -1; }
      if (dTeam >= 0) endDelivery(t === dTeam, b.x, b.y);
      if (lastPossTeam >= 0 && t !== lastPossTeam) m.swings++;
      lastPossTeam = t;
    }
    if (st.phase === 'play') {
      m.playS += dt;
      // thirds relative to team 0's attack in the current half: 0 = team 0's defensive third
      const g0 = attackGoalY(0, st.half), rel = g0 > 0 ? b.y / PITCH.LENGTH : 1 - b.y / PITCH.LENGTH;
      m.thirds[rel < 1 / 3 ? 0 : rel < 2 / 3 ? 1 : 2] += dt;
      if (lastPossTeam >= 0) m.possT[lastPossTeam] += dt;
    }
    // stuck: ball not moving outside goal/half-time phases
    const moved = Math.abs(b.x - lx) + Math.abs(b.y - ly) + Math.abs(b.z - lz) > 1e-4;
    lx = b.x; ly = b.y; lz = b.z;
    if (!moved && st.phase !== 'goal' && st.phase !== 'halftime' && st.phase !== 'end' &&
        st.phase !== 'foul' && st.phase !== 'sendoff' && st.phase !== 'reset') {
      stillT += dt;
    } else {
      if (stillT > STUCK_S) m.stuck++;
      if (stillT > m.stuckMax) m.stuckMax = stillT;
      stillT = 0;
    }
    if (prevPhase !== st.phase && st.phase === 'kickoff') lastShotT = m.playS;   // gaps measured per open-play stretch
    const shotsNow = st.aux.shots0 + st.aux.shots1;
    if (shotsNow !== m.shots[0] + m.shots[1]) { m.shots[0] = st.aux.shots0; m.shots[1] = st.aux.shots1; lastShotT = m.playS; }
    if (m.playS - lastShotT > m.longestNoShot) m.longestNoShot = m.playS - lastShotT;
  }
  if (stillT > STUCK_S) m.stuck++;
  m.stepMs = (performance.now() - t0) / Math.max(1, st.tick);
  m.aiMsPerTick = o.profile ? aiMs / Math.max(1, st.tick) : null;
  if (o.profile) {
    let acc = 0, k = 0; const lim = 0.99 * st.tick;
    for (; k < 64; k++) { acc += aiHist[k]; if (acc >= lim) break; }
    m.aiP99Ms = (k + 1) / 100;
  }
  m.ticks = st.tick;
  m.score = [st.score[0], st.score[1]];
  m.goals = st.score[0] + st.score[1];
  m.onTarget = [st.aux.onTgt0, st.aux.onTgt1];
  m.saves = [st.aux.saves0, st.aux.saves1];
  m.fouls = st.aux.fouls0 + st.aux.fouls1;
  // U3 (owner item 8): cards and send-offs
  m.yellows = (st.aux.yel0 ?? 0) + (st.aux.yel1 ?? 0);
  m.reds = (st.aux.red0 ?? 0) + (st.aux.red1 ?? 0);
  m.sendOffs = st.players.filter((p) => p.sentOff).length;
  m.offsides = (st.aux.offs0 ?? 0) + (st.aux.offs1 ?? 0);                 // U5
  m.tactics = [st.tac?.[0]?.preset ?? 0, st.tac?.[1]?.preset ?? 0];
  m.stamina90Team = [0, 1].map((t) => { const l = st.players.filter((p, i) => i % 11 !== 0 && !p.sentOff && p.team === t); return l.reduce((a, p) => a + p.stamina, 0) / Math.max(1, l.length); });
  m.stamina90 = r2(st.players.filter((p, i) => i % 11 !== 0 && !p.sentOff).reduce((a, p, _, l) => a + p.stamina / l.length, 0));
  return m;
}

const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const k = s.length >> 1; return s.length & 1 ? s[k] : 0.5 * (s[k - 1] + s[k]); };
const r2 = (v) => Math.round(v * 100) / 100;

/** Aggregate per-match metrics and evaluate the §3.6 acceptance. */
export function summarize(ms) {
  const n = ms.length, sum = (f) => ms.reduce((s, m) => s + f(m), 0);
  const shots = sum((m) => m.shots[0] + m.shots[1]);
  const onT = sum((m) => m.onTarget[0] + m.onTarget[1]);
  const saves = sum((m) => m.saves[0] + m.saves[1]);
  const goals = sum((m) => m.goals);
  const playS = sum((m) => m.playS);
  const dead = ms.flatMap((m) => m.dead);
  const th = [0, 1, 2].map((k) => sum((m) => m.thirds[k]));
  const thT = th[0] + th[1] + th[2] || 1;
  const sp = {};
  for (const k of Object.keys(ms[0].setPieces)) sp[k] = r2(sum((m) => m.setPieces[k]) / n);
  const s = {
    matches: n,
    goalsPerMatch: r2(goals / n),
    homeGoals: sum((m) => m.score[0]), awayGoals: sum((m) => m.score[1]),
    shotsPerMatch: r2(shots / n),
    secondsPerShot: r2(playS / Math.max(1, shots)),
    shotAccuracy: r2(onT / Math.max(1, shots)),
    savesPerMatch: r2(saves / n),
    saveRate: r2(saves / Math.max(1, onT)),
    possessionSwingsPerMatch: r2(sum((m) => m.swings) / n),
    passesPerMatch: r2(sum((m) => m.passes) / n),
    passCompletion: r2(sum((m) => m.passesOk) / Math.max(1, sum((m) => m.passes))),
    // U1-ai-space delivery metrics (ground passes + long balls + crosses + throws)
    deliveriesPerMatch: r2(sum((m) => m.deliveries) / n),
    deliveryCompletion: r2(sum((m) => m.deliveriesOk) / Math.max(1, sum((m) => m.deliveries))),
    avgPassLength_m: r2(sum((m) => m.passLenSum) / Math.max(1, sum((m) => m.deliveriesOk))),
    longPassesPerMatch: r2(sum((m) => m.longOk) / n),
    longPassAttemptsPerMatch: r2(sum((m) => m.longAll) / n),
    switchesPerMatch: r2(sum((m) => m.switches) / n),
    crossesPerMatch: r2(sum((m) => m.crosses) / n),
    crossCompletion: r2(sum((m) => m.crossesOk) / Math.max(1, sum((m) => m.crosses))),
    thirdsShare: th.map((v) => r2(v / thT)),
    homePossession: r2(sum((m) => m.possT[0]) / Math.max(1e-9, sum((m) => m.possT[0] + m.possT[1]))),
    setPiecesPerMatch: sp,
    restartDeadMedian_s: r2(median(dead)), restartDeadMax_s: r2(dead.length ? Math.max(...dead) : 0),
    stuckStates: sum((m) => m.stuck), stillMax_s: r2(Math.max(...ms.map((m) => m.stuckMax))),
    longestNoShot_s: r2(Math.max(...ms.map((m) => m.longestNoShot))),
    foulsPerMatch: r2(sum((m) => m.fouls) / n),
    yellowsPerMatch: r2(sum((m) => m.yellows ?? 0) / n),
    redsPerMatch: r2(sum((m) => m.reds ?? 0) / n),
    sendOffsPerMatch: r2(sum((m) => m.sendOffs ?? 0) / n),
    offsidesPerMatch: r2(sum((m) => m.offsides ?? 0) / n),                // U5
    stamina90: r2(sum((m) => m.stamina90 ?? 1) / n),
    // U4: foul stoppage (whistle → open play) by card class, and per match
    foulStoppage_s: Object.fromEntries(['none', 'yellow', 'red'].map((name, c) => {
      const v = ms.flatMap((m) => (m.foulStop ?? []).filter((f) => f[0] === c).map((f) => f[1]));
      return [name, { n: v.length, median: r2(median(v)), max: r2(v.length ? Math.max(...v) : 0) }];
    })),
    foulStoppagePerMatch_s: r2(sum((m) => (m.foulStop ?? []).reduce((a, f) => a + f[1], 0)) / n),
    stepMsPerTick: Math.round(sum((m) => m.stepMs) / n * 1e4) / 1e4,
    aiMsPerTick: ms[0].aiMsPerTick == null ? null : Math.round(sum((m) => m.aiMsPerTick) / n * 1e4) / 1e4,
    aiP99MsPerTick: ms[0].aiP99Ms == null ? null : Math.max(...ms.map((m) => m.aiP99Ms)),
  };
  s.acceptance = {
    // U27 (D-U27-3): floor 2 → 1.5 goals: the CPU strike error (realism first, owner U26/U27) takes arcade to ~1.6
    // U55 (D-U55-7, owner "Encender todo"): floor 1.5 → 0.7: the low block at the box edge and the defender who
    // follows the dropping forward take AI-vs-AI to ~0.77 (behaviour first, D-U55-0)
    goals: { value: s.goalsPerMatch, target: '0.7–8', pass: s.goalsPerMatch >= 0.7 && s.goalsPerMatch <= 8 },
    stuck: { value: s.stuckStates, target: '0', pass: s.stuckStates === 0 },
    restartDead: { value: s.restartDeadMedian_s, target: '≤ 3 s median', pass: s.restartDeadMedian_s <= 3 },
    // U55 (D-U55-7): ≤ 25 → ≤ 28 s (the low block: ~26.4 s)
    shotRate: { value: s.secondsPerShot, target: '≤ 28 s per shot', pass: s.secondsPerShot <= 28 },
    // U1 (D-U1-ai-7): upper bound 0.70 → 0.75 — the owner asked for a keeper that saves more (target 0.65–0.75, D-U1-8)
    // U55 (D-U55-7): upper 0.75 → 0.82 (shots from outside a low block: ~0.80)
    saveRate: { value: s.saveRate, target: '0.45–0.82', pass: s.saveRate >= 0.45 && s.saveRate <= 0.82 },
    aiBudget: { value: s.aiP99MsPerTick, target: '≤ 0.3 ms p99 (22 players)', pass: s.aiP99MsPerTick == null || s.aiP99MsPerTick <= 0.3 },
  };
  s.pass = Object.values(s.acceptance).every((a) => a.pass);
  // B2-fix-game: one-sided matches (fun critic) — every team should get ≥ 2 shots per match.
  // Reported beside the §3.6 acceptance; it does not change s.pass.
  const low = ms.filter((m) => m.shots[0] < 2 || m.shots[1] < 2).length;
  const zero = ms.filter((m) => m.shots[0] === 0 || m.shots[1] === 0).length;
  s.funChecks = {
    eachTeam2Shots: { value: `${n - low}/${n}`, target: 'each team ≥ 2 shots in every match', pass: low === 0, lowShotMatches: low, zeroShotMatches: zero },
    // U3 (owner item 8, D-U3-game-2): referee targets, reported beside §3.6 (no exit code)
    fouls: { value: s.foulsPerMatch, target: '4–10 per match', pass: s.foulsPerMatch >= 4 && s.foulsPerMatch <= 10 },
    yellows: { value: s.yellowsPerMatch, target: '1–3 per match', pass: s.yellowsPerMatch >= 1 && s.yellowsPerMatch <= 3 },
    reds: { value: s.redsPerMatch, target: '0.05–0.2 per match', pass: s.redsPerMatch >= 0.05 && s.redsPerMatch <= 0.2 },
  };
  return s;
}

/** Markdown report. */
export function toMarkdown(s, ms, args) {
  const L = [];
  L.push(`# Fun acceptance — AI vs AI (SYNTHESIS §3.6)`, '');
  L.push(`Generated by \`node tools/qa/fun.mjs ${args}\`. ${s.matches} matches, difficulty **${ms.difficulty}**, ` +
    `half ${ms.half} s. Result: **${s.pass ? 'PASS' : 'FAIL'}**.`, '');
  L.push('| Check | Value | Target | Pass |', '|---|---|---|---|');
  for (const [k, a] of Object.entries(s.acceptance)) L.push(`| ${k} | ${a.value} | ${a.target} | ${a.pass ? 'yes' : '**no**'} |`);
  for (const [k, a] of Object.entries(s.funChecks || {})) L.push(`| ${k} (fun check, not §3.6) | ${a.value} | ${a.target} | ${a.pass ? 'yes' : '**no**'} |`);
  L.push('', '## Totals', '', '| Metric | Value |', '|---|---|');
  for (const [k, v] of Object.entries(s)) if (k !== 'acceptance' && k !== 'funChecks' && k !== 'pass' && k !== 'matches') L.push(`| ${k} | ${typeof v === 'object' ? JSON.stringify(v) : v} |`);
  L.push('', '## Matches', '', '| seed | home–away | score | shots | on tgt | saves | swings | passes ok/all | dead med s | thirds % | stuck | fouls | Y/R |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const m of ms.list) {
    const tt = m.thirds[0] + m.thirds[1] + m.thirds[2] || 1;
    L.push(`| ${m.seed} | ${m.home}–${m.away} | ${m.score[0]}–${m.score[1]} | ${m.shots[0]}+${m.shots[1]} | ${m.onTarget[0]}+${m.onTarget[1]} | ${m.saves[0]}+${m.saves[1]} | ${m.swings} | ${m.passesOk}/${m.passes} | ${r2(median(m.dead))} | ${m.thirds.map((v) => Math.round((100 * v) / tt)).join('/')} | ${m.stuck} | ${m.fouls} | ${m.yellows ?? 0}/${m.reds ?? 0} |`);
  }
  L.push('', 'Thirds are relative to the home side: defensive / middle / attacking third of the home team.', '');
  return L.join('\n');
}

function parseArgs(argv) {
  const a = { matches: 20, seed0: 1, half: 150, difficulty: 'normal', round: 'scratch', quiet: false, out: null, json: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = argv[i + 1];
    if (k === '--matches') { a.matches = +v; i++; } else if (k === '--seed0') { a.seed0 = +v; i++; }
    else if (k === '--half') { a.half = +v; i++; } else if (k === '--difficulty') { a.difficulty = v; i++; }
    else if (k === '--round') { a.round = v; i++; } else if (k === '--out') { a.out = v; i++; }
    else if (k === '--json') { a.json = v; i++; } else if (k === '--quiet') a.quiet = true;
    else if (k === '--set') { (a.set ??= []).push(v); i++; }
    else if (k === '--pitch') { a.pitch = v; i++; }
    else if (k === '--tactics') { a.tactics = v; i++; }          // U5: auto (default) | equilibrado (no auto tactic)
    else if (k === '--offside') { a.offside = v !== 'off'; i++; }
    else if (k === '--jobs') { a.jobs = +v; i++; }                // U6: run the matches in N child processes (same results as serial)
    else if (k === '--part') { a.part = v.split(',').map(Number); i++; }   // internal: k range [a, b) → raw match list on stdout
    else if (k === '--help' || k === '-h') { a.help = true; }
  }
  return a;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(0, 33).join('\n')); return; }
  const { T, teams } = loadAll({ difficulty: args.difficulty });
  for (const kv of args.set ?? []) {
    const eq = kv.indexOf('='), keys = kv.slice(0, eq).split('.'), raw = kv.slice(eq + 1);
    let o = T; for (const q of keys.slice(0, -1)) o = o[q];
    let v; try { v = JSON.parse(raw); } catch { v = raw; }
    o[keys.at(-1)] = v;
  }
  const pitchScale = args.pitch == null ? undefined : (isNaN(+args.pitch) ? pitchPreset(args.pitch).pitchScale : +args.pitch);
  let list = [];
  // U6: --jobs N splits the match indices over N child processes (each runs --part a,b); the match
  // list is identical to a serial run (every match is a pure function of its seed and pair)
  if (args.jobs > 1 && !args.part) {
    const { spawn } = await import('node:child_process');
    const n = args.matches, per = Math.ceil(n / args.jobs), rest = process.argv.slice(2).filter((x, i, a) => x !== '--jobs' && a[i - 1] !== '--jobs');
    const parts = [];
    for (let a = 0; a < n; a += per) parts.push([a, Math.min(n, a + per)]);
    const outs = await Promise.all(parts.map(([a, b]) => new Promise((res, rej) => {
      const ch = spawn(process.execPath, [fileURLToPath(import.meta.url), ...rest, '--part', `${a},${b}`, '--quiet'], { stdio: ['ignore', 'pipe', 'inherit'] });
      let buf = ''; ch.stdout.on('data', (d) => { buf += d; });
      ch.on('close', (code) => (code === 0 ? res(JSON.parse(buf)) : rej(new Error(`part ${a},${b} exit ${code}`))));
    })));
    list = outs.flat();
  }
  for (let k = args.part ? args.part[0] : list.length ? args.matches : 0; k < (args.part ? args.part[1] : args.matches); k++) {
    const [home, away] = pairFor(teams, k);
    const m = runFunMatch(T, teams, { seed: args.seed0 + k, home, away, halfLength_s: args.half, profile: true, pitchScale,
      tactics: args.tactics === 'equilibrado' ? [null, null] : 'auto', offside: args.offside ?? true, difficulty: args.difficulty });
    list.push(m);
    if (args.part) continue;
    if (!args.quiet) console.error(`#${k} seed ${m.seed} ${home}-${away} ${m.score.join('-')} shots ${m.shots.join('+')} saves ${m.saves.join('+')} swings ${m.swings} passes ${m.passesOk}/${m.passes} fouls ${m.fouls} off ${m.offsides} cards ${m.yellows}Y/${m.reds}R stuck ${m.stuck} ai ${m.aiMsPerTick?.toFixed(4)} ms`);
  }
  if (args.part) { process.stdout.write(JSON.stringify(list)); return; }
  const s = summarize(list);
  s.pitchScale = PITCH.PITCH_SCALE; s.pitch_m = [+PITCH.WIDTH.toFixed(2), +PITCH.LENGTH.toFixed(2)];
  const outDir = path.join(ROOT, 'docs/tracking/rounds', args.round);
  fs.mkdirSync(outDir, { recursive: true });
  const md = args.out ? path.resolve(args.out) : path.join(outDir, 'fun.md');
  const js = args.json ? path.resolve(args.json) : md.replace(/\.md$/, '.json');
  const argStr = process.argv.slice(2).join(' ');
  fs.writeFileSync(md, toMarkdown(s, { list, difficulty: args.difficulty, half: args.half }, argStr));
  fs.writeFileSync(js, JSON.stringify({ args, summary: s, matches: list.map((m) => ({ ...m, dead: undefined, foulStop: undefined, deadMedian: r2(median(m.dead)) })) }, null, 1));
  console.log(JSON.stringify(s, null, 1));
  if (!s.pass) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
