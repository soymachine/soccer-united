// challenge.js — U78 (D-U78-2): PRACTICE challenges with a score (PLAY → PRACTICE): a series of ten free kicks,
// penalties, crosses to finish, or shots to save with the goalkeeper in your hands.
//
// Like the dribble drill (drill.js) it re-arranges the match state after each sim step: offline only, no replay,
// never online. Everybody who has no part stands by the far corner. Everything is a function of the state and of
// its own small generator (seeded by the match seed and the series): no clock, no Math.random.
//
//   const d = createChallenge(T, 'freekick', { best });
//   d.after(sim, state, fire)      // after each sim.step; fire = P1 pressed a button this tick (starts the next series)
//   d.info                         // what the panel shows: { title, n, of, pts, best, last, lastPts, over, medal, record }
//   d.onOver = (pts) => …          // the series ended

import { CX, LENGTH, WIDTH, GOAL, attackedEnd, defendedEnd, goalLineY, penaltySpot } from './pitch.js';
import { attackAngle, setControl } from './common.js';
import { award, wallMask } from './rules.js';
import { kick } from './actions.js';
import { resetTarget } from './ai/foulseq.js';
import { atan2 } from '../engine/math/dmath.js';

const { sqrt, abs } = Math;

/** title, points needed for bronze / silver / gold (ten attempts). */
export const CHALLENGES = Object.freeze({
  freekick: { title: 'FREE KICKS', hint: 'HOLD SHOOT, AIM, LET GO', medals: [200, 400, 650] },
  penalty: { title: 'PENALTIES', hint: 'AIM AND HOLD SHOOT', medals: [500, 800, 1050] },
  cross: { title: 'FINISH THE CROSS', hint: 'MEET IT AND PRESS SHOOT', medals: [200, 400, 650] },
  keeper: { title: 'GOALKEEPER', hint: 'STICK + PASS: DIVE', medals: [350, 600, 850] },
});
export const SERIES = 10;
const FK = [[0, 20], [-7, 20], [7, 21], [-12, 19], [12, 19], [0, 24], [-9, 24], [9, 25], [-14, 22], [0, 28]];      // [m from the middle, m from the goal]
const SH = [[0, 20], [-6, 19], [6, 19], [-10, 18], [10, 18], [0, 17], [-5, 16], [5, 16], [-8, 15], [0, 14]];
const READY = 54, RESULT = 90, LIVE = 270;     // ticks: run-up, the result on screen, the longest attempt
const DEAD = new Set(['throw', 'corner', 'goalkick', 'freekick', 'penalty', 'foul', 'reset', 'sendoff', 'out']);
const _t = new Float64Array(3);

export function createChallenge(T, kind, { best = 0 } = {}) {
  const C = CHALLENGES[kind], keeper = kind === 'keeper', dead = kind === 'freekick' || kind === 'penalty';
  let mode = 'new', t = 0, me = -1, other = -1, mark = -1, seed = 1, series = 0, streak = 0, saved = 0, touched = false, post = false;
  const info = { title: C.title, hint: C.hint, n: 0, of: SERIES, pts: 0, best, last: '', lastPts: 0, over: false, medal: 0, record: false };
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const d = { kind, info, onOver: null, view: null, cut: false,      // view: the fixed point the camera holds (cross, keeper); cut: jump there now
    get mode() { return mode; }, get me() { return me; }, after, idx: () => ({ me, other, mark }) };

  function after(sim, state, fire = false) {
    state.clock = 0; state.aux.offMask = 0; state.aux.lostM = 0;
    if (state.phase === 'halftime' || state.phase === 'end') return;
    if (mode === 'new') { newSeries(state); start(sim, state); return; }
    t++;
    park(state);
    if (mode === 'over') { hold(state); if (fire && t > 60) { newSeries(state); start(sim, state); } return; }
    if (mode === 'result') { if (state.phase !== 'goal' && DEAD.has(state.phase)) dropDead(state); if (t >= RESULT) { if (info.n >= SERIES) finish(state); else start(sim, state); } return; }
    if (mode === 'ready') { ready(sim, state); return; }
    if (mode === 'aim') { if (state.phase === 'play') { mode = 'live'; t = 0; } return; }
    live(sim, state);
  }

  function newSeries(state) {
    seed = ((state.rngState >>> 0) ^ Math.imul(++series, 0x9e3779b1)) >>> 0; streak = 0;
    info.n = 0; info.pts = 0; info.over = false; info.record = false; info.medal = 0; info.last = ''; info.lastPts = 0;
  }
  function finish(state) {
    mode = 'over'; t = 0; info.over = true;
    info.medal = info.pts >= C.medals[2] ? 3 : info.pts >= C.medals[1] ? 2 : info.pts >= C.medals[0] ? 1 : 0;
    info.record = info.pts > info.best; if (info.record) info.best = info.pts;
    state.phase = 'play'; state.restart = null; state.score[0] = 0; state.score[1] = 0;
    const b = state.ball; b.x = CX; b.y = LENGTH / 2; b.z = 0; b.flags = 0;            // away from the net
    d.onOver?.(info.pts);
  }

  // ---- one attempt ----
  function start(sim, state) {
    const aux = state.aux, b = state.ball;
    for (const p of state.players) { p.act = 'idle'; p.actT = 0; p.vx = 0; p.vy = 0; p.stamina = 1; p.spr = 1; p.card = 0; }
    state.score[0] = 0; state.score[1] = 0; state.phase = 'play'; state.phaseT = 0; state.restart = null;
    b.owner = -1; b.flags = 0; b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0; b.spin = 0; b.at.t = 1e9; b.at.kicker = -1;
    aux.kickId = -1; aux.noOwnId = -1; aux.noOwnT = 0; aux.passTo = -1; aux.shot = 0; aux.noDirect = 0; aux.holdT = 0; aux.penDive = 9; aux.advBy = 0; aux.indir = 0; aux.spWait = 0; aux.fsMask = 0; aux.injMask = 0;
    saved = 0; touched = false; post = false; t = 0;
    const k = info.n++, end = keeper ? defendedEnd(0, state.half) : attackedEnd(0, state.half), gy = goalLineY(end), into = end === 0 ? 1 : -1;
    me = keeper ? 0 : best9(state, 0); other = -1; mark = -1;
    info.last = '';
    d.cut = true; d.wall = 0; d.view = dead ? null : { x: CX, y: gy + into * (keeper ? 9.5 : 8) };
    if (dead) {
      let x = CX, y;
      if (kind === 'penalty') { penaltySpot(end, _t); x = _t[0]; y = _t[1]; } else { x = CX + FK[k][0]; y = gy + into * sqrt(FK[k][1] * FK[k][1] - FK[k][0] * FK[k][0]); }
      state.restart = { kind, team: 0, x, y, takerId: me };
      const a = atan2(gy - y, CX - x), p = state.players[me];
      const ux = (CX - x) / sqrt((CX - x) * (CX - x) + (gy - y) * (gy - y)), uy = (gy - y) / sqrt((CX - x) * (CX - x) + (gy - y) * (gy - y));
      put(p, x - ux * 0.6, y - uy * 0.6, a);
      put(state.players[11], CX, gy + into * (kind === 'penalty' ? 0.3 : 0.8), a + Math.PI);
      setControl(state, 0, me);
      aux.fsMask = kind === 'freekick' ? wallMask(sim, state, 0, x, y) : 0;
      award(sim, state, kind, 0, x, y, true);
      aux.takeT = 600;
      for (let i = 12; i < 22; i++) if ((aux.fsMask >> i) & 1 && resetTarget(sim, state, i, _t) === 1) put(state.players[i], _t[0], _t[1], _t[2]);
      park(state);
      mode = 'aim';
      return;
    }
    if (keeper) {
      other = best9(state, 1);
      const x = CX + SH[k][0], y = gy + into * sqrt(SH[k][1] * SH[k][1] - SH[k][0] * SH[k][0]), a = atan2(gy - y, CX - x);
      b.x = x; b.y = y;
      put(state.players[other], x + (x - CX) * 0.12, y + into * 4.2, a);
      put(state.players[0], CX, gy + into * 1, a + Math.PI);
      setControl(state, 0, 0); state.ctl[0].gk = 1;
    } else {
      const side = rnd() < 0.5 ? -1 : 1;
      other = best9(state, 0) === 7 ? 8 : 7; mark = 11 + 4;
      const wx = CX + side * (20 + 5 * rnd()), wy = gy + into * (5 + 9 * rnd());
      b.x = wx < 1 ? 1 : wx > WIDTH - 1 ? WIDTH - 1 : wx; b.y = wy;
      put(state.players[other], b.x, b.y + into * 0.6, atan2(0, -side));
      put(state.players[me], CX - side * 1.5, gy + into * 16, attackAngle(0, state.half));
      put(state.players[mark], CX - side * 1.5 + (rnd() - 0.5) * 4, gy + into * 11.5, attackAngle(1, state.half));
      put(state.players[11], CX, gy + into * 1, attackAngle(1, state.half));
      setControl(state, 0, me);
    }
    d.bx = b.x; d.by = b.y;
    park(state);
    mode = 'ready';
  }

  /** The run-up of the shooter / the winger; then the ball leaves on a flight worked out to its target. */
  function ready(sim, state) {
    const b = state.ball, p = state.players[other], end = keeper ? defendedEnd(0, state.half) : attackedEnd(0, state.half), gy = goalLineY(end), into = end === 0 ? 1 : -1;
    b.x = d.bx; b.y = d.by; b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0; b.owner = -1; b.flags = 0;
    setControl(state, 0, me); if (keeper) state.ctl[0].gk = 1;
    if (keeper) {
      const k = t < READY - 34 ? 0 : 1, dx = b.x - p.x, dy = b.y - p.y, D = sqrt(dx * dx + dy * dy);
      p.vx = k && D > 0.6 ? dx / D * 6.5 : 0; p.vy = k && D > 0.6 ? dy / D * 6.5 : 0; p.act = k && D > 0.6 ? 'run' : 'idle'; p.face = atan2(dy, dx);
    } else { p.vx = 0; p.vy = 0; p.x = b.x; p.y = b.y + into * 0.6; }
    if (t < READY) return;
    let tx, ty, tz, v;
    if (keeper) {
      const c = 0.35 + 0.6 * sqrt(rnd());
      tx = CX + (rnd() < 0.5 ? -1 : 1) * c * (GOAL.halfWidth - 0.25); ty = gy; tz = rnd() < 0.5 ? 0.15 : 0.3 + 1.7 * rnd(); v = 15.5 + 0.6 * info.n;
    } else { tx = CX + (rnd() - 0.5) * 7; ty = gy + into * (7 + 4 * rnd()); tz = rnd() < 0.3 ? 0.6 : 1.75; v = 14 + 3 * rnd(); }
    const dx = tx - b.x, dy = ty - b.y, D = sqrt(dx * dx + dy * dy), tm = D / v * (1 + 0.5 * sim.BP.drag * D);
    const vz = (tz + 0.5 * sim.BP.g * tm * tm) / tm;
    p.vx = 0; p.vy = 0; p.face = atan2(dy, dx);
    kick(sim, state, other, dx / D * v, dy / D * v, vz, keeper ? 'shot' : 'cross', -1);
    b.vx = dx / D * v; b.vy = dy / D * v; b.vz = vz;                       // as worked out (kick() scales for the ball options)
    if (!keeper) state.aux.passTo = me;
    mode = 'live'; t = 0;
  }

  function live(sim, state) {
    const b = state.ball;
    if (!keeper && b.lastTouch === me) touched = true;
    for (const e of sim.events) { if (e.kind === 'save') saved = e.catch ? 2 : 1; else if (e.kind === 'post') post = true; }
    if (state.phase === 'goal') {
      const mine = state.restart && state.restart.team === 1;
      if (keeper) return mine ? result('GOAL', 0) : result('BEATEN', 0);
      if (!mine) return result('OWN GOAL', 0);
      const c = Math.max(abs(b.x - CX) / GOAL.halfWidth, b.z / GOAL.crossbarZ), corner = Math.round(50 * Math.min(1, Math.max(0, c * 1.25 - 0.25)) / 5) * 5;
      const first = !dead && touched && t < 150;
      return result(corner >= 40 ? 'TOP CORNER!' : 'GOAL!', 100 + corner + (first ? 30 : 0));
    }
    const held = b.owner >= 0 && state.players[b.owner].team === (keeper ? 0 : 1);
    if (keeper) {
      if (held || (DEAD.has(state.phase) && saved) || (saved && t > 50)) return result(saved === 1 ? 'SAVED!' : 'CAUGHT!', saved === 1 ? 100 : 120);
      if (DEAD.has(state.phase) || t > LIVE) return result(post ? 'OFF THE POST' : 'NO GOAL', 50);
      return;
    }
    if (held || DEAD.has(state.phase) || t > LIVE) {
      const st = saved && kind !== 'penalty';                              // on target counts a little
      result(post ? 'OFF THE WOODWORK' : saved ? 'SAVED' : held && dead ? 'BLOCKED' : held ? 'LOST' : 'MISSED', post || st ? 25 : 0);
    }
  }

  function result(text, pts) {
    if (pts >= 100) { pts += 10 * Math.min(5, streak); streak++; } else streak = 0;
    info.last = text; info.lastPts = pts; info.pts += pts; mode = 'result'; t = 0;
  }

  // ---- everybody else ----
  function dropDead(state) { state.restart = null; state.phase = 'play'; state.phaseT = 0; state.aux.spWait = 0; state.aux.fsMask = 0; }
  function hold(state) { const b = state.ball; if (DEAD.has(state.phase) || state.phase === 'goal' || state.phase === 'kickoff') dropDead(state); b.vx = 0; b.vy = 0; b.vz = 0; b.owner = -1; state.players[me].vx = 0; state.players[me].vy = 0; }
  function park(state) {
    const far = goalLineY(keeper ? attackedEnd(0, state.half) : defendedEnd(0, state.half)), into = far < LENGTH / 2 ? 1 : -1;
    for (let k = 0; k < state.players.length; k++) {
      if (k === me || k === other || k === mark || (k === 11 && !keeper) || ((state.aux.fsMask >> k) & 1) || (kind === 'freekick' && wall(k))) continue;
      const q = state.players[k];
      q.x = 1 + (k % 11) * 0.9 + q.team * 11; q.y = far + into * 6; q.vx = 0; q.vy = 0;
      if (q.act !== 'idle') { q.act = 'idle'; q.actT = 0; }
    }
    if (state.aux.fsMask) d.wall = state.aux.fsMask;
  }
  const wall = (k) => mode !== 'new' && (((d.wall | 0) >> k) & 1) === 1;      // the men of the wall stay there after the kick
  /** The best finisher among the starters. */
  function best9(state, team) {
    let b = team * 11 + 9, v = -1;
    for (let k = team * 11 + 1; k < team * 11 + 11; k++) { const s = state.players[k].attr.shooting; if (s > v) { v = s; b = k; } }
    return b;
  }
  return d;
}

function put(p, x, y, face) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face > Math.PI ? face - 2 * Math.PI : face <= -Math.PI ? face + 2 * Math.PI : face; p.act = 'idle'; p.actT = 0; }

// ---- best scores (localStorage 'su.practice') ----
const KEY = 'su.practice';
export function loadBests(storage = globalThis.localStorage) {
  try { const o = JSON.parse(storage?.getItem(KEY) || '{}'), r = {}; for (const k of Object.keys(CHALLENGES)) r[k] = Number.isFinite(o?.[k]) ? o[k] | 0 : 0; return r; } catch { return { freekick: 0, penalty: 0, cross: 0, keeper: 0 }; }
}
export function saveBest(kind, pts, storage = globalThis.localStorage) {
  const b = loadBests(storage); if (!(pts > b[kind])) return b;
  b[kind] = pts; try { storage?.setItem(KEY, JSON.stringify(b)); } catch { /* private mode */ }
  return b;
}
