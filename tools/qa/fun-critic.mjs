#!/usr/bin/env node
// fun-critic.mjs — B2 gameplay/fun critic probes (scripted human input tapes
// against the real src/game/sim.js). Complements tools/qa/fun.mjs (AI vs AI).
//
//   node tools/qa/fun-critic.mjs [--json FILE] [--only latency,dribble,...]
//
// Probes (each prints numbers; nothing here changes the sim):
//   latency    press/release → 'kick' event ticks for tap pass, hold shot, lob,
//              chip, slide, header; set-piece tap → kick
//   dribble    ball–foot distance and losses: straight run, 90° turns, zigzag,
//              180° reverse at speed; open-play trap of a 14 m/s pass
//   shooting   goal rate of a human full-power shot from a grid of spots vs the
//              real keeper AI (no outfield defenders), straight vs curled
//              (aftertouch toward the far post); repeat-exploit check
//   tackles    human slide from front / side / behind: ball won vs foul rate;
//              AI fouls on the scripted human over full matches
//   setpieces  force every restart (throw, corner, goal kick, free kick,
//              penalty, kick-off after goal, half-time): resolves? ticks to
//              'play', with an idle human and with a tapping human
//   matches    human (scripted bot / idle) vs CPU at every level: score, max
//              dead ball, max still ball, players outside the pitch, phases
//   lopsided   AI-vs-AI per-half breakdown of one-sided fun.mjs matches
//
// Deterministic (seeded); uses only Node built-ins.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const { loadData, makeBot } = await imp('tests/helpers/sim-harness.mjs');
const { createMatch, inputFromVector, createInput } = await imp('src/game/state.js');
const { createSim } = await imp('src/game/sim.js');
const { award } = await imp('src/game/rules.js');
const { matchSetup } = await imp('src/game/teams.js');
const PITCH = await imp('src/game/pitch.js');   // live bindings (U2: LENGTH/WIDTH/CX follow setPitchScale)
const { attackGoalY } = await imp('src/game/common.js');

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const only = opt('only', '') ? new Set(opt('only').split(',')) : null;
const want = (k) => !only || only.has(k);

const DATA = { normal: loadData(), easy: loadData({ difficulty: 'easy' }), hard: loadData({ difficulty: 'hard' }) };
const { T, teams } = DATA.normal;
const UP = -Math.PI / 2;
const r2 = (v) => Math.round(v * 100) / 100;
const OUT = {};

// ---------------------------------------------------------------------------
// scenario helpers (same conventions as tests/sim.test.mjs)
// ---------------------------------------------------------------------------
function newMatch(o = {}, D = DATA.normal) {
  return createMatch(matchSetup(D.teams, { seed: 1, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null], ...o }));
}
function live(seed = 1, o = {}, D = DATA.normal) {
  const st = newMatch({ seed, ...o }, D), sim = createSim(D.T);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  return { st, sim };
}
function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
function give(st, i) {
  const p = st.players[i], b = st.ball;
  b.owner = i; b.flags = 0; b.x = p.x + Math.cos(p.face) * 0.4; b.y = p.y + Math.sin(p.face) * 0.4; // lint-allow: QA tool
  b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0; b.lastTouch = i; b.lastTeam = p.team; b.spin = 0;
  st.aux.kickId = -1; st.aux.noOwnT = 0;
  if (p.ctrl < 0 && p.team === 0) { st.players[st.ctrlOf[0]].ctrl = -1; st.ctrlOf[0] = i; p.ctrl = 0; }
}
function clear(st, team, y0) { for (let k = 1; k < 11; k++) put(st.players[team * 11 + k], 2 + k * 0.8, y0); }
/** Run n ticks; inputFn(t, inp, st) fills the slot-0 InputFrame. Returns events with tick offsets. */
function run(st, sim, n, inputFn) {
  const evs = [], inp = [createInput(), null];
  for (let t = 0; t < n; t++) {
    inp[0].fire = false; inp[0].fire2 = false; inp[0].mag = 0;
    inputFn?.(t, inp[0], st);
    for (const e of sim.step(st, inp)) evs.push({ ...e, t });
    if (st.phase === 'goal' && evs.some((e) => e.kind === 'goal')) break;
  }
  return evs;
}
const pct = (a, q) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

// ---------------------------------------------------------------------------
// 1. Input → kick latency
// ---------------------------------------------------------------------------
if (want('latency')) {
  const L = {};
  // tap pass: press at t=0 for k ticks, release at t=k. Latency from press and from release.
  for (const hold of [1, 3, 6]) {
    const { st, sim } = live(3); clear(st, 1, 5);
    const i = st.ctrlOf[0]; put(st.players[i], PITCH.CX, 70, UP); put(st.players[7], PITCH.CX + 1, 55); give(st, i);
    const ev = run(st, sim, 40, (t, o) => inputFromVector(0, -1, t < hold, false, o));
    const k = ev.find((e) => e.kind === 'kick' && e.by === i);
    L[`tapPass_hold${hold}`] = k ? { type: k.type, pressToKick_ticks: k.t, releaseToKick_ticks: k.t - hold } : 'no kick';
  }
  // hold shot
  for (const hold of [10, 24, 36]) {
    const { st, sim } = live(3); clear(st, 1, 5);
    const i = st.ctrlOf[0]; put(st.players[i], PITCH.CX, 30, UP); give(st, i);
    const ev = run(st, sim, 60, (t, o) => inputFromVector(0, -1, t < hold, false, o));
    const k = ev.find((e) => e.kind === 'kick' && e.by === i);
    L[`shot_hold${hold}`] = k ? { type: k.type, power: r2(k.power), pressToKick_ticks: k.t, releaseToKick_ticks: k.t - hold } : 'no kick';
  }
  // lob (fire2) and chip (back + tap)
  {
    const { st, sim } = live(3); clear(st, 1, 5);
    const i = st.ctrlOf[0]; put(st.players[i], PITCH.CX, 50, UP); give(st, i);
    const ev = run(st, sim, 20, (t, o) => inputFromVector(0, -1, false, t === 0, o));
    const k = ev.find((e) => e.kind === 'kick' && e.by === i);
    L.lob = k ? { type: k.type, pressToKick_ticks: k.t } : 'no kick';
  }
  {
    const { st, sim } = live(3); clear(st, 1, 5);
    const i = st.ctrlOf[0]; put(st.players[i], PITCH.CX, 50, UP); give(st, i);
    const ev = run(st, sim, 20, (t, o) => inputFromVector(0, 1, t < 2, false, o));
    const k = ev.find((e) => e.kind === 'kick' && e.by === i);
    L.backTapChip = k ? { type: k.type, pressToKick_ticks: k.t, releaseToKick_ticks: k.t - 2 } : 'no kick';
  }
  // slide: opponent carrier 2 m ahead, press once
  {
    const { st, sim } = live(3); clear(st, 1, 5);
    const i = st.ctrlOf[0], v = 20;
    put(st.players[v], PITCH.CX, 50, Math.PI / 2); give(st, v);
    put(st.players[i], PITCH.CX, 52.5, UP);
    let slideT = -1;
    run(st, sim, 20, (t, o) => { if (slideT < 0 && st.players[i].act === 'slide') slideT = t; inputFromVector(0, -1, t === 1, false, o); });
    L.slide_pressToAct_ticks = slideT < 0 ? 'no slide' : slideT - 1;
  }
  // set-piece: human taker tap → kick (throw-in)
  {
    const { st, sim } = live(3);
    award(sim, st, 'throw', 0, 0, 50);
    const taker = st.restart.takerId, human = st.ctrlOf[0] === taker;
    let pressT = -1;
    const ev = run(st, sim, 600, (t, o) => { if (pressT < 0 && st.phaseT > 0.5) pressT = t; inputFromVector(1, 0, pressT >= 0 && t < pressT + 2, false, o); });
    const k = ev.find((e) => e.kind === 'kick');
    L.throwIn_tap = { humanIsTaker: human, pressToKick_ticks: k ? k.t - pressT : 'no kick', type: k?.type };
  }
  OUT.latency = L;
}

// ---------------------------------------------------------------------------
// 2. Dribble: ball sticks?
// ---------------------------------------------------------------------------
if (want('dribble')) {
  const D = {};
  const path = (name, n, dirFn) => {
    const { st, sim } = live(3); clear(st, 1, 2); clear(st, 0, 108);
    const i = st.ctrlOf[0]; put(st.players[i], PITCH.CX, 90, UP); give(st, i);
    let lostAt = -1, maxD = 0, sumD = 0, cnt = 0, fwd = 0;
    run(st, sim, n, (t, o) => {
      const [dx, dy] = dirFn(t); inputFromVector(dx, dy, false, false, o);
      const p = st.players[i], b = st.ball;
      if (b.owner !== i && lostAt < 0) lostAt = t;
      if (lostAt < 0) { const d = Math.hypot(b.x - p.x, b.y - p.y); maxD = Math.max(maxD, d); sumD += d; cnt++; }
    });
    const p = st.players[i];
    D[name] = { ticks: n, lostAtTick: lostAt, ballFootMax_m: r2(maxD), ballFootMean_m: r2(sumD / Math.max(1, cnt)), endSpeed_mps: r2(Math.hypot(p.vx, p.vy)), moved_m: r2(Math.hypot(p.x - PITCH.CX, p.y - 90)) };
  };
  path('straight_3s', 180, () => [0, -1]);
  path('turn90_every40', 200, (t) => (((t / 40) | 0) % 2 ? [1, 0] : [0, -1]));
  path('zigzag45_every20', 200, (t) => (((t / 20) | 0) % 2 ? [0.7, -0.7] : [-0.7, -0.7]));
  path('reverse180_at_60', 120, (t) => (t < 60 ? [0, -1] : [0, 1]));
  path('stop_and_go', 180, (t) => ((t % 60) < 30 ? [0, -1] : [0, 0]));
  // trap: team-mate passes 14 m/s along the ground to the human at 20 m
  {
    const res = [];
    for (const v of [10, 14, 18, 22]) {
      const { st, sim } = live(3); clear(st, 1, 5);
      const i = st.ctrlOf[0]; put(st.players[i], PITCH.CX, 60, UP);
      const b = st.ball; b.owner = -1; b.flags = 0; b.x = PITCH.CX; b.y = 40; b.z = 0; b.vx = 0; b.vy = v; b.vz = 0; b.lastTouch = 5; b.lastTeam = 0; st.aux.kickId = -1;
      let got = -1;
      run(st, sim, 300, (t) => { if (got < 0 && st.ball.owner === i) got = t; });
      res.push({ v_mps: v, trapped: got >= 0, ticks: got });
    }
    D.trap = res;
  }
  OUT.dribble = D;
}

// ---------------------------------------------------------------------------
// 3. Shooting: can you score with skill? exploits?
// ---------------------------------------------------------------------------
const KEEPER_TEAMS = ['FRA', 'BRA', 'ITA', 'SCO', 'NGA', 'USA', 'ARG', 'DEN'];
function shotTrial(seed, x, dy, hold, mode, D = DATA.normal) {
  const { st, sim } = live(seed, { away: KEEPER_TEAMS[seed % KEEPER_TEAMS.length] }, D); clear(st, 1, 100);
  const i = st.ctrlOf[0], gy = attackGoalY(0, st.half), y = gy + dy;
  // aim: 'centre' = goal centre; 'far'/'near' = 1 m outside the far/near post (goal assist pulls it in);
  // 'farCurl' = far-post aim + aftertouch stick toward the goal centre for the window
  const side = x <= PITCH.CX ? 1 : -1, tx = mode === 'centre' ? PITCH.CX : mode === 'near' ? PITCH.CX - side * 4.7 : PITCH.CX + side * 4.7;
  const ax = tx - x, ay = gy - y;
  put(st.players[i], x, y, Math.atan2(ay, ax)); give(st, i); // lint-allow: QA tool
  let kicked = -1;
  const ev = run(st, sim, 240, (t, o) => {
    if (kicked < 0 && st.players[i].act === 'kick') kicked = t;
    if (kicked < 0) inputFromVector(ax, ay, t < hold, false, o);      // stick held through the release tick
    else if (mode === 'farCurl' && t - kicked < 20) inputFromVector(-side, 0, false, false, o);
    else if (mode === 'nearCurl' && t - kicked < 20) inputFromVector(side, 0, false, false, o);
  });
  const goal = ev.some((e) => e.kind === 'goal' && e.team === 0);
  const save = ev.some((e) => e.kind === 'save');
  const k = ev.find((e) => e.kind === 'kick' && e.by === i);
  const p = st.players[i];
  return { goal, save, type: k?.type, kickDist: k ? Math.abs(gy - (y + (p.y - y))) : -1 };
}
if (want('shooting')) {
  const S = { grid: [], byDist: {}, byMode: {}, byHold: {} };
  const N = +opt('n', 10);
  const acc = (o, k, g) => { (o[k] ??= [0, 0]); o[k][0] += g; o[k][1]++; };
  for (const dy of [8, 11, 16, 22, 28]) for (const x of [PITCH.CX - 12, PITCH.CX - 6, PITCH.CX]) for (const hold of [16, 26, 36]) for (const mode of ['centre', 'far', 'farCurl', 'near']) {
    let g = 0, sv = 0;
    for (let k = 0; k < N; k++) { const r = shotTrial(100 + k, x, dy, hold, mode); g += r.goal; sv += r.save; }
    S.grid.push({ x, d: dy, hold, mode, goal: r2(g / N), save: r2(sv / N) });
    acc(S.byDist, dy, g / N); acc(S.byMode, mode, g / N); acc(S.byHold, hold, g / N);
  }
  for (const o of [S.byDist, S.byMode, S.byHold]) for (const k of Object.keys(o)) o[k] = r2(o[k][0] / o[k][1]);
  // binary cells: same input → same result on every seed (no keeper variance)
  S.cellsAlways = S.grid.filter((c) => c.goal === 1).length; S.cellsNever = S.grid.filter((c) => c.goal === 0).length; S.cells = S.grid.length;
  // repeat exploit: the best cells, 40 seeds, normal and hard keepers
  const best = [...S.grid].sort((a, b) => b.goal - a.goal).slice(0, 4);
  S.repeatExploit = {};
  for (const c of best) for (const lvl of ['normal', 'hard']) {
    let g = 0; for (let k = 0; k < 40; k++) g += shotTrial(500 + k, c.x, c.d, c.hold, c.mode, DATA[lvl]).goal;
    S.repeatExploit[`${lvl}_x${r2(c.x)}_d${c.d}_h${c.hold}_${c.mode}`] = r2(g / 40);
  }
  OUT.shooting = S;
}

// ---------------------------------------------------------------------------
// 4. Tackles / slides
// ---------------------------------------------------------------------------
if (want('tackles')) {
  const R = {};
  // carrier (team 1, idx 20) runs down (+y). Human slides from front/side/behind at ~2.2 m.
  const cases = { front: [0, 2.2, UP], side: [2.2, 0, Math.PI], behind: [0, -2.2, Math.PI / 2], diagFront: [1.6, 1.6, -3 * Math.PI / 4] };
  for (const [name, [ox, oy, face]] of Object.entries(cases)) {
    let won = 0, foul = 0, miss = 0, pen = 0, cards = 0;
    const N = 40;
    for (let seed = 1; seed <= N; seed++) {
      const { st, sim } = live(seed); clear(st, 1, 5); st.aux.ref = 1;
      const i = st.ctrlOf[0], v = 20;
      put(st.players[v], PITCH.CX, 50, Math.PI / 2); give(st, v);
      put(st.players[i], PITCH.CX + ox, 50 + oy, face);
      const ev = run(st, sim, 90, (t, o) => {
        const b = st.ball, p = st.players[i];
        inputFromVector(b.x - p.x, b.y - p.y, t === 1, false, o);
      });
      const f = ev.find((e) => e.kind === 'foul');
      if (f) { foul++; pen += f.penalty ? 1 : 0; }
      else if (ev.some((e) => e.kind === 'tackle' && e.by === i && e.won)) won++;
      else miss++;
      cards += ev.filter((e) => e.kind === 'card').length;
    }
    R[name] = { n: N, won, foul, miss, cards };
  }
  OUT.tackles = R;
}

// ---------------------------------------------------------------------------
// 5. Set pieces: force each, idle human and tapping human
// ---------------------------------------------------------------------------
if (want('setpieces')) {
  const P = {};
  const kinds = [
    ['throw', 0, 0, 40], ['throw', 1, PITCH.WIDTH, 70], ['corner', 0, 0, 0], ['corner', 1, PITCH.WIDTH, PITCH.LENGTH],
    ['goalkick', 0, PITCH.CX - 9, PITCH.LENGTH - 5.5], ['goalkick', 1, PITCH.CX - 9, 5.5], ['freekick', 0, PITCH.CX, 25], ['freekick', 1, PITCH.CX, PITCH.LENGTH - 30],
    ['penalty', 0, PITCH.CX, 11], ['penalty', 1, PITCH.CX, PITCH.LENGTH - 11],
  ];
  for (const human of ['idle', 'tap', 'none']) {
    for (const [kind, team, x, y] of kinds) {
      const { st, sim } = live(7, human === 'none' ? { humans: [null, null] } : {});
      award(sim, st, kind, team, x, y);
      const takerHuman = st.ctrlOf[0] === st.restart.takerId;
      let t0 = st.tick, resolved = -1, kickType = null, after = '';
      const ev = run(st, sim, 900, (t, o) => {
        if (human === 'tap' && st.phase === kind && st.phaseT > 0.3 && st.phaseT < 0.36) o.fire = true;
        if (resolved < 0 && st.phase === 'play') resolved = st.tick - t0;
      });
      kickType = ev.find((e) => e.kind === 'kick')?.type ?? null;
      // what happened in the next 4 s after it went live
      const g = ev.find((e) => e.kind === 'goal'); if (g) after = `goal t${g.team}`;
      P[`${human}:${kind}:t${team}`] = { takerHuman, toPlay_ticks: resolved, kick: kickType, then: after || st.phase };
    }
  }
  // kick-off after a goal, half-time → 2nd half kick-off, end
  {
    const st = newMatch({ seed: 4, halfLength_s: 20 }), sim = createSim(T);
    const seq = []; let last = st.phase, since = 0, maxRestart = 0, goalsSeen = 0;
    const b = st.ball;
    // force a goal at ~3 s of play
    let forced = false;
    while (st.phase !== 'end' && st.tick < 20000) {
      if (!forced && st.phase === 'play' && st.phaseT > 3) { forced = true; b.owner = -1; b.flags = 0; b.x = PITCH.CX; b.y = 3; b.z = 0.3; b.vx = 0; b.vy = -20; b.vz = 0; b.lastTouch = 9; b.lastTeam = 0; st.players[11].x = PITCH.CX + 26; st.players[11].y = 3; }
      for (const e of sim.step(st, [createInput(), null])) if (e.kind === 'goal') goalsSeen++;
      since++;
      if (st.phase !== last) { seq.push(`${last}(${since})`); if (['kickoff'].includes(last)) maxRestart = Math.max(maxRestart, since); last = st.phase; since = 0; }
    }
    P.flow_goal_halftime_end = { phases: seq.join(' → ').slice(0, 600), goalsSeen, ended: st.phase === 'end', maxKickoffTicks: maxRestart };
  }
  OUT.setpieces = P;
}

// ---------------------------------------------------------------------------
// 6. Human vs CPU full matches
// ---------------------------------------------------------------------------
function matchProbe(D, seed, home, away, mode) {
  const st = createMatch(matchSetup(D.teams, { seed, home, away, humans: [{ team: 0 }, null] }));
  const sim = createSim(D.T), bot = makeBot(0), inp = [null, null], idle = createInput();
  let stillT = 0, stillMax = 0, deadT = 0, deadMax = 0, outside = 0, outsideMax = 0, cpuFoulsOnHuman = 0, humanFouls = 0, kicks = [0, 0];
  const phases = {}; let lx = st.ball.x, ly = st.ball.y;
  while (st.phase !== 'end' && st.tick < 60000) {
    inp[0] = mode === 'bot' ? bot(st) : idle;
    for (const e of sim.step(st, inp)) {
      if (e.kind === 'foul') { if (st.players[e.by].team === 1) cpuFoulsOnHuman++; else humanFouls++; }
      if (e.kind === 'kick') kicks[e.team]++;
    }
    phases[st.phase] = (phases[st.phase] || 0) + 1;
    const b = st.ball, moved = Math.abs(b.x - lx) + Math.abs(b.y - ly) > 1e-4; lx = b.x; ly = b.y;
    stillT = !moved && !['goal', 'halftime', 'end'].includes(st.phase) ? stillT + 1 : 0; stillMax = Math.max(stillMax, stillT);
    deadT = ['kickoff', 'throw', 'corner', 'goalkick', 'freekick', 'penalty'].includes(st.phase) ? deadT + 1 : 0; deadMax = Math.max(deadMax, deadT);
    if (st.phase === 'play') {
      let o = 0; for (const p of st.players) if (!p.sentOff && (p.x < -1.5 || p.x > PITCH.WIDTH + 1.5 || p.y < -1.5 || p.y > PITCH.LENGTH + 1.5)) o++;
      if (o) outside++; outsideMax = Math.max(outsideMax, o);
    }
  }
  return { seed, home, away, mode, score: st.score.join('–'), ended: st.phase === 'end', stillMax_s: r2(stillMax / 60), deadMax_s: r2(deadMax / 60), ticksWithPlayerOutside: outside, maxPlayersOutside: outsideMax, foulsByCPU: cpuFoulsOnHuman, foulsByHumanTeam: humanFouls, kicks: kicks.join('/'), shots: `${st.aux.shots0}/${st.aux.shots1}` };
}
if (want('matches')) {
  const M = [];
  for (const lvl of ['easy', 'normal', 'hard']) for (const [seed, h, a] of [[1, 'BRA', 'SCO'], [2, 'ENG', 'FRA'], [3, 'SCO', 'BRA']]) M.push({ lvl, ...matchProbe(DATA[lvl], seed, h, a, 'bot') });
  M.push({ lvl: 'normal', ...matchProbe(DATA.normal, 5, 'ENG', 'FRA', 'idle') });
  OUT.matches = M;
}

// ---------------------------------------------------------------------------
// 7. Lopsided AI-vs-AI matches from fun.mjs: per-half split
// ---------------------------------------------------------------------------
if (want('lopsided')) {
  const Lp = [];
  for (const [seed, home, away] of [[5, 'NGA', 'FRA'], [10, 'ARG', 'ITA'], [11, 'MEX', 'USA'], [19, 'CRO', 'POR'], [1, 'BRA', 'ENG']]) {
    const st = createMatch(matchSetup(teams, { seed, home, away, halfLength_s: 150, humans: [null, null] }));
    const sim = createSim(T);
    const h = { 1: { shots: [0, 0], goals: [0, 0], yHist: [0, 0, 0, 0, 0], poss: [0, 0], gkHold: [0, 0] }, 2: { shots: [0, 0], goals: [0, 0], yHist: [0, 0, 0, 0, 0], poss: [0, 0], gkHold: [0, 0] } };
    let lastPoss = -1;
    while (st.phase !== 'end' && st.tick < 60000) {
      const s0 = st.aux.shots0, s1 = st.aux.shots1;
      const ev = sim.step(st, [null, null]);
      const H = h[st.half];
      for (const e of ev) if (e.kind === 'goal') H.goals[e.team]++;
      H.shots[0] += st.aux.shots0 - s0; H.shots[1] += st.aux.shots1 - s1;
      if (st.phase === 'play') {
        H.yHist[Math.min(4, Math.max(0, Math.floor(st.ball.y / (PITCH.LENGTH / 5))))]++;
        if (st.ball.owner >= 0) { lastPoss = st.players[st.ball.owner].team; if (st.ball.flags & 2) H.gkHold[lastPoss]++; }
        if (lastPoss >= 0) H.poss[lastPoss]++;
      }
    }
    for (const k of [1, 2]) { const H = h[k], n = H.yHist.reduce((a, b) => a + b, 0) || 1; H.yHist = H.yHist.map((v) => Math.round((100 * v) / n)); const pn = H.poss[0] + H.poss[1] || 1; H.poss = H.poss.map((v) => Math.round((100 * v) / pn)); }
    Lp.push({ seed, home, away, score: st.score.join('–'), half1: h[1], half2: h[2], team0AttacksH1: attackGoalY(0, 1) < 1 ? 'top(y=0)' : 'bottom' });
  }
  OUT.lopsided = Lp;
}

// ---------------------------------------------------------------------------
// 8. Retention under pressure, penalties, AI out of play
// ---------------------------------------------------------------------------
if (want('extra')) {
  const X = {};
  // human gets the ball at the centre spot facing the attacked goal and runs straight at it (no skill)
  for (const lvl of ['easy', 'normal', 'hard']) {
    const keep = [], reach = [];
    for (let seed = 1; seed <= 30; seed++) {
      const { st, sim } = live(seed, {}, DATA[lvl]);
      const i = st.ctrlOf[0]; put(st.players[i], PITCH.CX, PITCH.LENGTH / 2, UP); give(st, i);
      let lost = -1;
      run(st, sim, 600, (t, o) => { if (lost < 0 && st.ball.owner !== i) lost = t; if (lost < 0) inputFromVector(0, -1, false, false, o); });
      keep.push(lost < 0 ? 600 : lost); reach.push(lost < 0 ? 1 : 0);
    }
    X[`straightRunKeep_${lvl}`] = { medianTicks: pct(keep, 0.5), p90Ticks: pct(keep, 0.9), keptAll600: reach.reduce((a, b) => a + b, 0) };
  }
  // penalties: CPU taker vs CPU keeper, human taker (straight / corner aim) vs CPU keeper
  for (const who of ['cpu', 'humanCentre', 'humanCorner']) {
    let g = 0; const N = 40;
    for (let seed = 1; seed <= N; seed++) {
      const { st, sim } = live(seed, who === 'cpu' ? { humans: [null, null], away: KEEPER_TEAMS[seed % 8] } : { away: KEEPER_TEAMS[seed % 8] });
      award(sim, st, 'penalty', 0, PITCH.CX, 11);
      const ev = run(st, sim, 400, (t, o) => { if (who !== 'cpu' && st.phase === 'penalty' && st.phaseT > 0.4) inputFromVector(who === 'humanCorner' ? 0.45 : 0, -1, st.phaseT < 0.7, false, o); });
      g += ev.some((e) => e.kind === 'goal' && e.team === 0) ? 1 : 0;
    }
    X[`penalty_${who}`] = r2(g / N);
  }
  // AI-vs-AI: players outside the field of play during open play
  let ticks = 0, outT = 0, maxOut = 0, worst = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const st = newMatch({ seed, humans: [null, null] }), sim = createSim(T);
    while (st.phase !== 'end' && st.tick < 40000) {
      sim.step(st, [null, null]);
      if (st.phase !== 'play') continue;
      ticks++; let o = 0;
      for (const p of st.players) { if (p.sentOff) continue; const d = Math.max(-p.x, p.x - PITCH.WIDTH, -p.y, p.y - PITCH.LENGTH); if (d > 1) { o++; worst = Math.max(worst, d); } }
      if (o) outT++; maxOut = Math.max(maxOut, o);
    }
  }
  X.aiOutOfPlay = { openPlayTicks: ticks, ticksWithPlayerOver1mOutside: outT, maxPlayers: maxOut, worst_m: r2(worst) };
  OUT.extra = X;
}

const json = JSON.stringify(OUT, null, 1);
if (opt('json')) fs.writeFileSync(path.resolve(opt('json')), json);
console.log(json);
