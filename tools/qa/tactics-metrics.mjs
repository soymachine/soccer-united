#!/usr/bin/env node
// tactics-metrics.mjs — U5 (docs/design/tactics.md §10): measure what each tactic does.
//
//   node tools/qa/tactics-metrics.mjs --n 40 --preset all --vs equilibrado [--offside on|off] [--difficulty normal]
//   node tools/qa/tactics-metrics.mjs --auto              # automatic assignment of every team (+ indexes)
//   node tools/qa/tactics-metrics.mjs --bands --n 60      # score-state adjustments ON vs OFF
//   node tools/qa/tactics-metrics.mjs --attr vision --n 30   # attribute probe: whole team at 9 vs 1
//   [--jobs 4] (U5c: worker threads, presets mode; identical numbers) [--seed0 1]
//   [--half 150] [--out docs/tracking/rounds/scratch/tactics-metrics (U6-fix: was U5's folder)] [--no-write] [--quiet]
//
// CPU vs CPU matches on pairFor() teams (LARGE pitch, the default). The preset under test plays home in
// even matches and away in odd ones, with the same seeds as the base (vs vs vs, i.e. EQUILIBRADO mirror),
// so team quality cancels; every number below is for the tested side, compared with the same side
// in the base. Metrics follow §10.2 (per team, open play only). Output: <out>.md and <out>.json.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadAll, pairFor, runFunMatch } from './fun.mjs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const PITCH = await imp('src/game/pitch.js');
const { ownGoalY } = await imp('src/game/common.js');
const TAC = await imp('src/game/tactics.js');

const PASS_KINDS = new Set(['pass', 'lob', 'cross', 'gkthrow', 'throwin', 'punt']);
const LONG_M = 30, HIGH_M = 56, AFTERLOSS_S = 5, SPRINT_FRAC = 0.85;

// ---------------------------------------------------------------------------
// one match with per-tick probes
// ---------------------------------------------------------------------------
function zeroSide() {
  return {
    lineS: 0, lineN: 0, lenS: 0, widS: 0, oopN: 0, widIpS: 0, ipN: 0, fwDepthS: 0, fwN: 0, behindS: 0, behindN: 0,
    poss: 0, play: 0, passes: 0, passLenS: 0, passOk: 0, longN: 0, kicksTracked: 0,
    ppdaPass: 0, ppdaAct: 0, rec: [0, 0, 0], recHigh: 0, recAfterLoss: 0, losses: 0,
    shots: 0, shotsAgainst: 0, shotsFar: 0, shotsAgainstFar: 0, goals: 0, against: 0,
    fouls: 0, yellows: 0, reds: 0, offsCommitted: 0, offsProvoked: 0, stamina: 0, sprintT: 0, runT: 0,
    recToShot: [], points: 0,
    gapS: 0, gapN: 0, bankS: 0, bankN: 0, blkS: 0, blkN: 0, headers: 0, dispossessed: 0, passTried: 0,
    winLineS: 0, winLineN: 0, winShots: 0, winT: 0,
  };
}

/** Run one match; returns [side0, side1] metric objects (raw sums). */
export function measureMatch(T, teams, o) {
  const S = [zeroSide(), zeroSide()];
  let lastOwnerTeam = -1, lossT = [-1e9, -1e9], recT = [-1, -1];
  let kickTeam = -1, kx = 0, ky = 0, dt = 0;
  const shotN = [0, 0];
  const depth = (t, y, half) => (ownGoalY(t, half) === 0 ? y : PITCH.LENGTH - y);
  const onTick = (st, evs, sim) => {
    dt = sim.dt;
    const L = PITCH.LENGTH, half = st.half, b = st.ball, ps = st.players;
    for (const e of evs) {
      if (e.kind === 'kick') {
        const kp = ps[e.by], t = kp.team;
        if (e.type === 'header') S[t].headers++;
        if (e.type === 'pass' && kp.ctrl < 0) S[t].passTried++;
        if (PASS_KINDS.has(e.type)) {
          S[t].passes++;
          // PPDA: opponent passes made in their own 60 % (from their goal)
          if (depth(t, kp.y, half) <= 0.6 * L) S[1 - t].ppdaPass++;
          kickTeam = t; kx = kp.x; ky = kp.y;
        } else kickTeam = -1;
      } else if (e.kind === 'tackle' && e.by >= 0) {
        const t = ps[e.by].team;
        if (e.won && e.victim >= 0) S[1 - t].dispossessed++;
        if (depth(1 - t, b.y, half) <= 0.6 * L) S[t].ppdaAct++;
      } else if (e.kind === 'foul' && e.by >= 0) {
        const t = ps[e.by].team; S[t].fouls++;
        if (depth(1 - t, b.y, half) <= 0.6 * L) S[t].ppdaAct++;
      } else if (e.kind === 'card' && e.player >= 0) {
        const t = ps[e.player].team; if (e.color === 'red') S[t].reds++; else S[t].yellows++;
      } else if (e.kind === 'offside') {
        const t = e.team; S[t].offsCommitted++; S[1 - t].offsProvoked++;
      } else if (e.kind === 'goal') {
        const t = e.team; if (t === 0 || t === 1) { S[t].goals++; S[1 - t].against++; }
      } else if (e.kind === 'phase' && e.phase !== 'play') { lastOwnerTeam = -1; recT[0] = recT[1] = -1; }
    }
    // shots: the sim's own counters (aux.shots{t}); spot = the shooter's position
    for (let t = 0; t < 2; t++) {
      const n = t === 0 ? st.aux.shots0 : st.aux.shots1;
      while (shotN[t] < n) {
        shotN[t]++;
        const by = st.ball.lastTouch >= 0 ? ps[st.ball.lastTouch] : null;
        const far = by ? PITCH.LENGTH - depth(t, by.y, half) > 18 : false;   // distance from the goal it attacks
        S[t].shots++; S[1 - t].shotsAgainst++;
        if (o.bandWindow) {
          const c = st.half === 2 ? o.halfLength_s + st.clock : st.clock, gm = (c / (2 * o.halfLength_s)) * 90;
          if (st.score[t] < st.score[1 - t] && gm >= 60) S[t].winShots++;
        }
        if (far) { S[t].shotsFar++; S[1 - t].shotsAgainstFar++; }
        if (recT[t] >= 0) { S[t].recToShot.push((st.tick - recT[t]) * dt); recT[t] = -1; }
      }
    }
    if (st.phase !== 'play') return;
    const own = b.owner >= 0 ? ps[b.owner].team : -1;
    if (own >= 0) {
      if (kickTeam >= 0) {                                   // completed / lost delivery
        if (own === kickTeam) {
          const d = Math.hypot(b.x - kx, b.y - ky);
          S[own].passOk++; S[own].passLenS += d; S[own].kicksTracked++; if (d >= LONG_M) S[own].longN++;
        }
        kickTeam = -1;
      }
      if (lastOwnerTeam >= 0 && own !== lastOwnerTeam) {
        const dd = depth(own, b.y, half), th = dd < L / 3 ? 0 : dd < 2 * L / 3 ? 1 : 2;
        S[own].rec[th]++;
        if (L - dd <= HIGH_M) S[own].recHigh++;
        if (dd >= 0.4 * L) S[own].ppdaAct++;
        S[lastOwnerTeam].losses++; lossT[lastOwnerTeam] = st.tick;
        if ((st.tick - lossT[own]) * dt <= AFTERLOSS_S) S[own].recAfterLoss++;
        recT[own] = st.tick;
      }
      lastOwnerTeam = own;
    }
    const posT = own >= 0 ? own : b.lastTeam;
    if (o.bandWindow) {                                       // U5-fix-game: §10.4 bands measured inside the band window only
      const c = st.half === 2 ? o.halfLength_s + st.clock : st.clock, gm = (c / (2 * o.halfLength_s)) * 90;
      for (let t = 0; t < 2; t++) {
        const diff = st.score[t] - st.score[1 - t];
        if (diff > 0 && gm >= 65 && posT === 1 - t) {
          let ls = 0, ln = 0;
          for (let k = 1; k < 11; k++) { const p = ps[t * 11 + k]; if (!p.sentOff && p.role === 'DF') { ls += depth(t, p.y, half); ln++; } }
          if (ln) { S[t].winLineS += ls / ln; S[t].winLineN++; }
        }
        if (diff < 0 && gm >= 60) S[t].winT += dt;
      }
    }
    for (let t = 0; t < 2; t++) {
      const s = S[t];
      s.play += dt;
      if (posT === t) s.poss += dt;
      let mfNearD = 1e18, mfNear = 0, dfS = 0, dfN = 0, mn = 1e9, mx = -1e9, xmn = 1e9, xmx = -1e9, fwMax = -1e9, behind = 0, mfS = 0, mfN = 0, bmn = 1e9, bmx = -1e9;
      const bd = depth(t, b.y, half);
      for (let k = 1; k < 11; k++) {
        const p = ps[t * 11 + k];
        if (p.sentOff) continue;
        const d = depth(t, p.y, half);
        if (p.role === 'DF') { dfS += d; dfN++; }
        if (d < mn) mn = d; if (d > mx) mx = d; if (p.x < xmn) xmn = p.x; if (p.x > xmx) xmx = p.x;
        if (p.role === 'FW' && d > fwMax) fwMax = d;
        if (p.role === 'MF') { mfS += d; mfN++; const bd2 = (p.x - b.x) ** 2 + (p.y - b.y) ** 2; if (bd2 < mfNearD) { mfNearD = bd2; mfNear = d; } }
        if (p.role !== 'FW') { if (d < bmn) bmn = d; if (d > bmx) bmx = d; }
        if (d < bd) behind++;
        const sp = Math.hypot(p.vx, p.vy);
        if (sp > 0) { if (sp > SPRINT_FRAC * 9) s.sprintT += dt; else if (sp > 4) s.runT += dt; }
      }
      if (posT === 1 - t) {                                  // out of possession
        if (dfN) { s.lineS += dfS / dfN; s.lineN++; }
        s.lenS += mx - mn; s.widS += xmn < 1e8 ? xmx - xmn : 0; s.oopN++;
        if (fwMax > -1e8) { s.fwDepthS += fwMax; s.fwN++; }
        // U5-fix-game (D-U5-tactics-critic-2): DF–MF gap with the ball in the middle third; block length without FW
        if (dfN && mfN && bd >= L / 3 && bd < 2 * L / 3) {
          s.gapS += mfS / mfN - dfS / dfN; s.gapN++;
          // U5c-game (D-U5c-game-4): the midfield BANK = the midfielders without the one nearest the ball
          // (he is the one who steps out to press / chase); the gap between the DF line and that bank
          if (mfN > 1) { s.bankS += (mfS - mfNear) / (mfN - 1) - dfS / dfN; s.bankN++; }
        }
        if (bmx > bmn) { s.blkS += bmx - bmn; s.blkN++; }
      } else if (posT === t) {
        s.widIpS += xmx - xmn; s.ipN++;
        s.behindS += behind; s.behindN++;
      }
    }
  };
  const m = runFunMatch(T, teams, { ...o, onTick });
  for (let t = 0; t < 2; t++) {
    S[t].stamina = m.stamina90Team[t];
    S[t].points = m.score[t] > m.score[1 - t] ? 3 : m.score[t] === m.score[1 - t] ? 1 : 0;
    S[t].goals = m.score[t]; S[t].against = m.score[1 - t];
  }
  S.match = m;
  return S;
}

// ---------------------------------------------------------------------------
// aggregation
// ---------------------------------------------------------------------------
const median = (a) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); const k = s.length >> 1; return s.length & 1 ? s[k] : 0.5 * (s[k - 1] + s[k]); };
const r = (v, d = 2) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);

/** Mean metrics over a list of side objects. */
export function aggregate(sides) {
  const n = sides.length, sum = (f) => sides.reduce((a, s) => a + f(s), 0);
  const recAll = sum((s) => s.rec[0] + s.rec[1] + s.rec[2]);
  return {
    n,
    line_m: r(sum((s) => s.lineS) / Math.max(1, sum((s) => s.lineN)), 1),
    length_m: r(sum((s) => s.lenS) / Math.max(1, sum((s) => s.oopN)), 1),
    widthOut_m: r(sum((s) => s.widS) / Math.max(1, sum((s) => s.oopN)), 1),
    widthIn_m: r(sum((s) => s.widIpS) / Math.max(1, sum((s) => s.ipN)), 1),
    fwDepth_m: r(sum((s) => s.fwDepthS) / Math.max(1, sum((s) => s.fwN)), 1),
    behindBall: r(sum((s) => s.behindS) / Math.max(1, sum((s) => s.behindN)), 2),
    ppda: r(sum((s) => s.ppdaPass) / Math.max(1, sum((s) => s.ppdaAct)), 2),
    recOwn: r(sum((s) => s.rec[0]) / n, 1), recMid: r(sum((s) => s.rec[1]) / n, 1), recAtt: r(sum((s) => s.rec[2]) / n, 1),
    recOwnPct: r(100 * sum((s) => s.rec[0]) / Math.max(1, recAll), 1),
    recHigh: r(sum((s) => s.recHigh) / n, 1),
    recAfterLoss: r(sum((s) => s.recAfterLoss) / n, 1),
    possession: r(100 * sum((s) => s.poss) / Math.max(1e-9, sum((s) => s.play)), 1),
    passes: r(sum((s) => s.passes) / n, 1),
    passLen_m: r(sum((s) => s.passLenS) / Math.max(1, sum((s) => s.kicksTracked)), 1),
    longPct: r(100 * sum((s) => s.longN) / Math.max(1, sum((s) => s.kicksTracked)), 1),
    offsCommitted: r(sum((s) => s.offsCommitted) / n, 2), offsProvoked: r(sum((s) => s.offsProvoked) / n, 2),
    shots: r(sum((s) => s.shots) / n, 2), shotsAgainst: r(sum((s) => s.shotsAgainst) / n, 2),
    shotsAgainstFarPct: r(100 * sum((s) => s.shotsAgainstFar) / Math.max(1, sum((s) => s.shotsAgainst)), 1),
    goals: r(sum((s) => s.goals) / n, 2), against: r(sum((s) => s.against) / n, 2),
    pointsPct: r(100 * sum((s) => s.points) / (3 * n), 1),
    fouls: r(sum((s) => s.fouls) / n, 2), cards: r(sum((s) => s.yellows + s.reds) / n, 2),
    stamina90: r(sum((s) => s.stamina) / n, 3),
    sprintPct: r(100 * sum((s) => s.sprintT) / Math.max(1e-9, 10 * sum((s) => s.play)), 1),
    recToShot_s: r(median(sides.flatMap((s) => s.recToShot)), 1),
    gap_m: r(sum((s) => s.gapS) / Math.max(1, sum((s) => s.gapN)), 1),
    bankGap_m: r(sum((s) => s.bankS) / Math.max(1, sum((s) => s.bankN)), 1),
    block_m: r(sum((s) => s.blkS) / Math.max(1, sum((s) => s.blkN)), 1),
    headers: r(sum((s) => s.headers) / n, 2),
    passAcc: r(100 * sum((s) => s.passOk) / Math.max(1, sum((s) => s.passes)), 1),
    dispossPerMin: r(sum((s) => s.dispossessed) / Math.max(1e-9, sum((s) => s.poss) / 60), 3),
    winLine_m: r(sum((s) => s.winLineS) / Math.max(1, sum((s) => s.winLineN)), 1), winLineN: sum((s) => s.winLineN),
    winShotsPerMin: r(sum((s) => s.winShots) / Math.max(1e-9, sum((s) => s.winT) / 60), 2), winT: r(sum((s) => s.winT), 0),
  };
}

// ---------------------------------------------------------------------------
// acceptance (§10.4), relative to the base side
// ---------------------------------------------------------------------------
const CHECKS = {
  'presion-alta': (p, b) => [['line ≥ +6 m', p.line_m - b.line_m >= 6], ['PPDA ≤ 0.8×', p.ppda <= 0.8 * b.ppda],
    ['high rec ≥ 1.3×', p.recHigh >= 1.3 * b.recHigh], ['stamina ≤ −0.05', p.stamina90 - b.stamina90 <= -0.05]],
  asfixia: (p, b) => [['PPDA ≤ 0.65×', p.ppda <= 0.65 * b.ppda], ['high rec ≥ 1.6×', p.recHigh >= 1.6 * b.recHigh],
    ['fouls ≤ 1.6× & ≤ 3.25/side', p.fouls <= Math.max(1.6 * b.fouls, 0.5) && p.fouls <= 3.25], ['stamina ≤ −0.10', p.stamina90 - b.stamina90 <= -0.10]],
  // U5c-game (D-U5c-game-4): compactness = the DF line to the midfield BANK (midfielders without the one
  // nearest the ball, who steps out), ball in the middle third. Real compact blocks keep the lines 10–15 m
  // apart; the LARGE pitch is 1.4× longer (146.6 / 105 m), so ≤ 21 m here (≈ 15 m on a 105 m pitch) and
  // ≥ 4 m tighter than the BALANCED base (replaces U5b's "≤ base + 4 m", which any split block passed)
  'bloque-medio': (p, b) => [['PPDA ≥ 1.2×', p.ppda >= 1.2 * b.ppda], ['line −2..−8 m', p.line_m - b.line_m <= -2 && p.line_m - b.line_m >= -8],
    ['block (no FW) ≤ −4 m', p.block_m - b.block_m <= -4], ['DF–MF bank gap ≤ 21 m & ≤ base − 4 m', p.bankGap_m <= 21 && p.bankGap_m <= b.bankGap_m - 4]],
  'bloque-bajo': (p, b) => [['line ≤ −10 m', p.line_m - b.line_m <= -10], ['PPDA ≥ 1.5×', p.ppda >= 1.5 * b.ppda],
    ['own-third rec ≥ +10 pp', p.recOwnPct - b.recOwnPct >= 10], ['possession ≤ 47 %', p.possession <= 47],
    ['DF–MF bank gap ≤ 21 m & ≤ base − 4 m', p.bankGap_m <= 21 && p.bankGap_m <= b.bankGap_m - 4]],
  // D-U5-tactics-critic-2: CERROJO keeps its forwards up (fwHold), so its compactness is the block without them
  cerrojo: (p, b) => [['line ≤ −14 m', p.line_m - b.line_m <= -14], ['block (no FW) ≤ −8 m', p.block_m - b.block_m <= -8],
    ['shots against from > 18 m ≥ +10 pp', p.shotsAgainstFarPct - b.shotsAgainstFarPct >= 10]],
  posesion: (p, b) => [['possession ≥ 54 %', p.possession >= 54], ['pass length ≤ 0.9×', p.passLen_m <= 0.9 * b.passLen_m],
    ['long % ≤ 0.6×', p.longPct <= 0.6 * b.longPct], ['passes ≥ 1.2×', p.passes >= 1.2 * b.passes]],
  'juego-directo': (p, b) => [['pass length ≥ 1.15×', p.passLen_m >= 1.15 * b.passLen_m], ['long % ≥ 1.5×', p.longPct >= 1.5 * b.longPct],
    ['possession ≤ 48 %', p.possession <= 48]],
  contragolpe: (p, b) => [['FW depth ≥ +8 m', p.fwDepth_m - b.fwDepth_m >= 8], ['line ≤ −5 m', p.line_m - b.line_m <= -5],
    ['rec→shot ≤ 0.8×', p.recToShot_s <= 0.8 * b.recToShot_s], ['possession ≤ 48 %', p.possession <= 48]],
  'ataque-total': (p, b) => [['shots ≥ 1.2×', p.shots >= 1.2 * b.shots], ['shots against ≥ 1.1×', p.shotsAgainst >= 1.1 * b.shotsAgainst],
    ['line ≥ +8 m', p.line_m - b.line_m >= 8]],
};
const TRAP_PRESETS = new Set(['presion-alta', 'asfixia']);

// ---------------------------------------------------------------------------
// runners
// ---------------------------------------------------------------------------
function tacFor(T, id) {
  const p = TAC.getPreset(T, id);
  return { rec: p.rec, duty: p.duty, formation: p.formation };
}

function setMatches(D, args, testId, vsId) {
  const vs = tacFor(D.T, vsId), te = testId ? tacFor(D.T, testId) : vs, list = [];
  for (let k = 0; k < args.n; k++) {
    const [home, away] = pairFor(D.teams, k), s = k % 2;
    const tacs = [null, null], duties = [null, null], forms = [null, null];
    for (let t = 0; t < 2; t++) {
      const x = t === s ? te : vs;
      tacs[t] = x.rec;
      forms[t] = x.formation ?? D.teams.teams.find((q) => q.code === (t === 0 ? home : away)).formation;
      // U5c-game: the preset's duties by tag → slot indices (state.makeDuty ignores a {tag: id} object, so
      // until U5c tactics-metrics played every preset with the slot-default duties)
      duties[t] = TAC.dutiesFor(D.T, forms[t], x.duty);
    }
    list.push({ s, o: { seed: (args.seed0 ?? 1) + k, home, away, halfLength_s: args.half, offside: args.offside, difficulty: args.difficulty,
      tactics: tacs, duties, formations: forms } });
  }
  return list;
}

// U5c-game: --jobs N runs the matches of a set on N worker threads (same seeds, same per-match results;
// the sim is deterministic and every match is independent, so the aggregate is identical to the serial run)
let _pool = null;
function pool(jobs) {
  if (_pool) return _pool;
  const ws = Array.from({ length: jobs }, () => new Worker(new URL(import.meta.url), { workerData: { tacticsWorker: true } }));
  const wait = new Map();
  for (const w of ws) { w.unref(); w.on('message', (m) => { wait.get(m.id)(m.S); wait.delete(m.id); }); }
  let k = 0, id = 0;
  _pool = { close() { for (const w of ws) w.terminate(); }, run(job) { return new Promise((res) => { id++; wait.set(id, res); ws[k++ % ws.length].postMessage({ id, ...job }); }); } };
  return _pool;
}
if (!isMainThread && workerData?.tacticsWorker) {
  const cache = {};
  parentPort.on('message', ({ id, difficulty, o }) => {
    const D = (cache[difficulty] ??= loadAll({ difficulty }));
    const S = measureMatch(D.T, D.teams, o);
    parentPort.postMessage({ id, S: { 0: S[0], 1: S[1], match: S.match } });
  });
}

export async function runSetPar(D, args, testId, vsId) {
  if (!(args.jobs > 1)) return runSet(D, args, testId, vsId);
  const P = pool(args.jobs), list = setMatches(D, args, testId, vsId);
  const out = await Promise.all(list.map(({ o }) => P.run({ difficulty: args.difficulty, o })));
  const sides = [], others = [], matches = [];
  out.forEach((S, k) => { const s = list[k].s; sides.push(S[s]); others.push(S[1 - s]); matches.push(S.match); });
  return { test: aggregate(sides), opp: aggregate(others), matches };
}

export function runSet(D, args, testId, vsId, extra = {}) {
  const sides = [], others = [], matches = [];
  const vs = tacFor(D.T, vsId), te = testId ? tacFor(D.T, testId) : vs;
  for (let k = 0; k < args.n; k++) {
    const [home, away] = pairFor(D.teams, k), s = k % 2;           // tested side: home on even, away on odd
    const tacs = [null, null], duties = [null, null], forms = [null, null];
    for (let t = 0; t < 2; t++) {
      const x = t === s ? te : vs;
      tacs[t] = x.rec;
      forms[t] = x.formation ?? D.teams.teams.find((q) => q.code === (t === 0 ? home : away)).formation;
      // U5c-game: the preset's duties by tag → slot indices (state.makeDuty ignores a {tag: id} object, so
      // until U5c tactics-metrics played every preset with the slot-default duties)
      duties[t] = TAC.dutiesFor(D.T, forms[t], x.duty);
    }
    const o = { seed: (args.seed0 ?? 1) + k, home, away, halfLength_s: args.half, offside: args.offside, difficulty: args.difficulty,
      tactics: tacs, duties, formations: forms, ...extra.match?.(k, s) };
    const S = measureMatch(D.T, D.teams, o);
    sides.push(S[s]); others.push(S[1 - s]); matches.push(S.match);
  }
  return { test: aggregate(sides), opp: aggregate(others), matches };
}

function fmtRow(id, a, b) {
  const d = (k, dp = 1) => (a[k] == null || b[k] == null ? '–' : `${a[k]} (${a[k] - b[k] >= 0 ? '+' : ''}${r(a[k] - b[k], dp)})`);
  return `| ${id} | ${d('line_m')} | ${d('length_m')} | ${d('ppda', 2)} | ${d('recHigh')} | ${d('recOwnPct')} | ${d('possession')} | ${d('passes')} | ${d('passLen_m')} | ${d('longPct')} | ${d('fwDepth_m')} | ${d('behindBall', 2)} | ${d('shots', 2)} | ${d('shotsAgainst', 2)} | ${d('offsProvoked', 2)} | ${d('fouls', 2)} | ${d('stamina90', 3)} | ${a.pointsPct} | ${r(a.goals + a.against, 2)} | ${d('gap_m')} | ${d('bankGap_m')} | ${d('block_m')} |`;
}
const HEAD = '| preset | line m | length m | PPDA | high rec | own-third rec % | poss % | passes | pass len m | long % | FW depth m | behind ball | shots | shots vs | offs provoked | fouls | stamina 90\' | pts % | goals/match | DF–MF gap m (mid third) | DF–MF bank gap m | block no FW m |\n|' + '---|'.repeat(22);

async function presetsMode(D, args) {
  const ids = args.preset === 'all' ? D.T.tactics.presets.map((p) => p.id).filter((id) => id !== args.vs) : args.preset.split(',');
  const t0 = Date.now();
  const base = await runSetPar(D, args, null, args.vs);
  let hardBase = null, DH = null;
  const rows = [], json = { args, base: base.test, presets: {} };
  let allPass = true;
  for (const id of ids) {
    // §10.4: ASFIXIA is judged on `hard` against a hard base (the CPU only picks it on hard)
    const hard = id === 'asfixia' && args.difficulty !== 'hard';
    const a2 = hard ? { ...args, difficulty: 'hard' } : args;
    // U5-verify (D-U5-verify-1): the AI level comes from T (makeTuning difficulty), not from the match setup,
    // so a hard run needs a hard-loaded T (before, "hard" played the normal AI level)
    const Dx = hard ? (DH ??= loadAll({ difficulty: 'hard' })) : D;
    const bse = hard ? (hardBase ??= await runSetPar(Dx, a2, null, args.vs)) : base;
    const res = await runSetPar(Dx, a2, id, args.vs);
    const chk = (CHECKS[id] ?? (() => []))(res.test, bse.test);
    if (TRAP_PRESETS.has(id) && args.offside) chk.push(['offsides provoked ≥ 1.5×', res.test.offsProvoked >= 1.5 * Math.max(0.05, bse.test.offsProvoked)]);
    const gpm = res.test.goals + res.test.against;
    // U5/tactics-critic: was hard-coded `true`; fun.mjs plays the same halves, so the §10.4 band applies as is
    chk.push(['goals/match 1.6–3.6', gpm >= 1.6 && gpm <= 3.6]);
    chk.push(['points 30–70 %', res.test.pointsPct >= 30 && res.test.pointsPct <= 70]);
    const pass = chk.every(([, ok]) => ok);
    allPass &&= pass;
    json.presets[id] = { difficulty: a2.difficulty, test: res.test, opp: res.opp, checks: Object.fromEntries(chk.map(([k, ok]) => [k, ok])), goalsPerMatch: r(gpm, 2) };
    rows.push({ id, res, chk, pass, bse, hard });
    if (!args.quiet) console.log(`${id.padEnd(14)} ${pass ? 'PASS' : 'FAIL'}  ${chk.filter(([, ok]) => !ok).map(([k]) => k).join(' · ')}`);
  }
  const below50 = rows.filter((x) => x.res.test.pointsPct < 50).length;
  json.below50 = below50;
  json.seconds = Math.round((Date.now() - t0) / 1000);
  let md = `# U5 tactics metrics\n\n\`node tools/qa/tactics-metrics.mjs --n ${args.n} --preset ${args.preset} --vs ${args.vs} --offside ${args.offside ? 'on' : 'off'} --difficulty ${args.difficulty}\` · halves ${args.half} s · LARGE pitch · ${json.seconds} s\n\n`;
  md += 'Numbers are per match for the tested side; in brackets the difference from the same side in the base (' + args.vs + ' mirror, same seeds and teams).\n\n';
  md += HEAD + '\n' + fmtRow(`base (${args.vs})`, base.test, base.test) + '\n';
  if (hardBase) md += fmtRow(`base hard (${args.vs})`, hardBase.test, hardBase.test) + '\n';
  for (const x of rows) md += fmtRow(x.hard ? `${x.id} (hard)` : x.id, x.res.test, x.bse.test) + '\n';
  md += '\n## Checks (§10.4)\n\n';
  for (const x of rows) md += `- **${x.id}** ${x.pass ? 'PASS' : 'FAIL'}: ${x.chk.map(([k, ok]) => `${ok ? '✓' : '✗'} ${k}`).join(' · ')}\n`;
  md += `\nPresets below 50 % of the points vs ${args.vs}: ${below50} (need ≥ 2).\n`;
  return { md, json, pass: allPass && below50 >= 2 };
}

async function autoMode(D, args) {
  const norms = TAC.leagueNorms(D.T, D.teams), count = {}, rows = [];
  for (const t of D.teams.teams) {
    const a = TAC.autoTactic(D.T, t, null, { difficulty: args.difficulty, seed: 0, norms, teamsJson: D.teams });
    count[a.preset] = (count[a.preset] ?? 0) + 1;
    rows.push({ team: t.code, tier: t.tier, ...Object.fromEntries(['line', 'press', 'poss', 'low', 'counter', 'aerial'].map((k) => [k, r(a.profile[k], 1)])), preset: a.preset, formation: a.formation, why: a.why });
  }
  let md = `# U5 automatic tactics (${args.difficulty})\n\n| team | tier | line | press | poss | low | counter | aerial | preset | formation | why |\n|${'---|'.repeat(11)}\n`;
  for (const x of rows) md += `| ${x.team} | ${x.tier} | ${x.line} | ${x.press} | ${x.poss} | ${x.low} | ${x.counter} | ${x.aerial} | ${x.preset} | ${x.formation} | ${x.why} |\n`;
  md += `\nDistribution: ${Object.entries(count).map(([k, v]) => `${k} ${v}`).join(' · ')}\n`;
  if (!args.quiet) console.log(md);
  const maxShare = Math.max(...Object.values(count));
  return { md, json: { rows, count }, pass: Object.keys(count).length >= 5 && maxShare <= 8 };
}

async function bandsMode(D, args) {
  // auto tactics with the in-match adjustments on vs off (T.tactics.adjust disabled by a huge eval interval).
  // U5-fix-game: measured INSIDE the band window only (§10.4): the DF line of a side ahead from minute 65
  // while the rival has the ball, the shots per minute of a side behind from minute 60.
  const run = (on) => {
    const sides = [];
    const saved = D.T.tactics.adjust.eval_s;
    if (!on) D.T.tactics.adjust.eval_s = 1e9;
    for (let k = 0; k < args.n; k++) {
      const [home, away] = pairFor(D.teams, k);
      const S = measureMatch(D.T, D.teams, { seed: 1 + k, home, away, halfLength_s: args.half, offside: args.offside, difficulty: args.difficulty,
        tactics: 'auto', bandWindow: true });
      sides.push(S[0], S[1]);
    }
    D.T.tactics.adjust.eval_s = saved;
    return aggregate(sides);
  };
  const on = run(true), off = run(false);
  const dLine = r(on.winLine_m - off.winLine_m, 1), shotsUp = r(on.winShotsPerMin / Math.max(1e-9, off.winShotsPerMin), 2);
  const chk = [['ahead ≥ 65\': line ≥ 4 m lower', dLine <= -4], ['behind ≥ 60\': shots ≥ +15 %', shotsUp >= 1.15]];
  let md = `# U5 score-state adjustments (${args.n} matches, auto tactics, in-window)\n\n`;
  md += '| bands | line of a side ahead ≥ 65\' (m, rival in possession) | samples | shots/min of a side behind ≥ 60\' | s behind |\n|---|---|---|---|---|\n';
  md += `| OFF | ${off.winLine_m} | ${off.winLineN} | ${off.winShotsPerMin} | ${off.winT} |\n| ON | ${on.winLine_m} | ${on.winLineN} | ${on.winShotsPerMin} | ${on.winT} |\n\n`;
  md += chk.map(([k, ok]) => `- ${ok ? '✓' : '✗'} ${k} (line Δ ${dLine} m, shots ×${shotsUp})`).join('\n') + '\n';
  if (!args.quiet) console.log(md);
  return { md, json: { on, off, dLine, shotsUp, checks: Object.fromEntries(chk) }, pass: chk.every(([, ok]) => ok) };
}

// §10.4 attribute probes: whole outfield at 9 vs 1 (this attribute only)
const ATTR_CHECKS = {
  vision: (a, b) => [['CPU pass accuracy +5 pp', a.passAcc - b.passAcc >= 5], ['offsides committed −30 %', a.offsCommitted <= 0.7 * Math.max(0.05, b.offsCommitted)]],
  heading: (a, b) => [['headers won ≥ 65 %', a.headers / Math.max(1e-9, a.headers + b.headers) >= 0.65]],
  dribbling: (a, b) => [['dispossessions per min of possession −25 %', a.dispossPerMin <= 0.75 * b.dispossPerMin]],
  positioning: (a, b) => [['offsides committed −40 %', a.offsCommitted <= 0.6 * Math.max(0.05, b.offsCommitted)]],
  endurance: (a, b) => [['stamina 90\' +0.25', a.stamina90 - b.stamina90 >= 0.25]],
};

async function attrMode(D, args) {
  const key = args.attr, T = D.T;
  // tested side: every outfield player at 9, opponent at 1 (only this attribute); keep everything else
  const sides = [], others = [];
  for (let k = 0; k < args.n; k++) {
    const [home, away] = pairFor(D.teams, k), s = k % 2;
    const teams = JSON.parse(JSON.stringify(D.teams));
    for (const t of teams.teams) {
      if (t.code !== home && t.code !== away) continue;
      const tested = (t.code === home) === (s === 0);
      for (const p of t.players) if (p.pos !== 'GK') p[key] = tested ? 9 : 1;
    }
    const S = measureMatch(T, teams, { seed: 1 + k, home, away, halfLength_s: args.half, offside: args.offside, difficulty: args.difficulty, tactics: [null, null] });
    sides.push(S[s]); others.push(S[1 - s]);
  }
  const a = aggregate(sides), b = aggregate(others);
  const chk = (ATTR_CHECKS[key] ?? (() => []))(a, b);
  let md = `# U5 attribute probe: ${key} 9 vs 1 (${args.n} matches)\n\n${HEAD}\n${fmtRow(`${key} = 9`, a, b)}\n${fmtRow(`${key} = 1`, b, b)}\n\n`;
  md += `| side | pass acc % | headers | dispossessed /min poss | offsides committed | offsides provoked |\n|---|---|---|---|---|---|\n`;
  md += `| 9 | ${a.passAcc} | ${a.headers} | ${a.dispossPerMin} | ${a.offsCommitted} | ${a.offsProvoked} |\n| 1 | ${b.passAcc} | ${b.headers} | ${b.dispossPerMin} | ${b.offsCommitted} | ${b.offsProvoked} |\n\n`;
  md += chk.map(([k, ok]) => `- ${ok ? '✓' : '✗'} ${k}`).join('\n') + '\n';
  if (!args.quiet) console.log(md);
  return { md, json: { attr: key, high: a, low: b, checks: Object.fromEntries(chk) }, pass: chk.every(([, ok]) => ok) };
}

function parseArgs(argv) {
  const a = { n: 40, preset: 'all', vs: 'equilibrado', offside: true, difficulty: 'normal', half: 150, out: 'docs/tracking/rounds/scratch/tactics-metrics', write: true, quiet: false, mode: 'presets', attr: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = argv[i + 1];
    if (k === '--n') { a.n = +v; i++; } else if (k === '--jobs') { a.jobs = +v; i++; } else if (k === '--seed0') { a.seed0 = +v; i++; } else if (k === '--preset') { a.preset = v; i++; } else if (k === '--vs') { a.vs = v; i++; }
    else if (k === '--offside') { a.offside = v !== 'off'; i++; } else if (k === '--difficulty') { a.difficulty = v; i++; }
    else if (k === '--half') { a.half = +v; i++; } else if (k === '--out') { a.out = v; i++; }
    else if (k === '--no-write') a.write = false; else if (k === '--quiet') a.quiet = true;
    else if (k === '--auto') a.mode = 'auto'; else if (k === '--bands') a.mode = 'bands';
    else if (k === '--attr') { a.mode = 'attr'; a.attr = v; i++; }
  }
  return a;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const D = loadAll({ difficulty: args.difficulty });   // U5-verify: the AI level of --difficulty
  const fn = { presets: presetsMode, auto: autoMode, bands: bandsMode, attr: attrMode }[args.mode];
  const { md, json, pass } = await fn(D, args);
  if (args.write) {
    const suffix = args.mode === 'presets' ? '' : `-${args.mode}${args.attr ? '-' + args.attr : ''}`;
    const base = path.resolve(ROOT, args.out + suffix);
    fs.mkdirSync(path.dirname(base), { recursive: true });
    fs.writeFileSync(base + '.md', md);
    fs.writeFileSync(base + '.json', JSON.stringify(json, null, 1));
    console.log(`wrote ${path.relative(ROOT, base)}.md/.json`);
  }
  if (args.mode === 'presets' && !args.quiet) console.log(md);
  console.log(pass ? 'tactics-metrics: PASS' : 'tactics-metrics: FAIL');
  _pool?.close();
  process.exitCode = pass ? 0 : 1;
}

if (isMainThread && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
