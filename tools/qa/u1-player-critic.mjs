#!/usr/bin/env node
// u1-player-critic.mjs — U1/player-critic scripted probes of the owner's 7 feedback
// items on the real sim (default profile): tap-pass targeting in live match states,
// hold power/direction, lob window sweep, ±90° curl in 4 kick directions, keeper
// save rate vs scripted human shots by placement. Prints JSON.
//   node tools/qa/u1-player-critic.mjs [--n 12]
import { loadData, matchSetup, makeBot } from '../../tests/helpers/sim-harness.mjs';
import { createMatch, inputFromVector, createInput } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
import { CX, LENGTH, WIDTH, GOAL } from '../../src/game/pitch.js';

const { T, teams } = loadData();
const N = +(process.argv[process.argv.indexOf('--n') + 1] || 12) || 12;
const UP = -Math.PI / 2;
const out = { pitch: { WIDTH, LENGTH } };

function live(seed = 3) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })), sim = createSim(T);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  return { st, sim };
}
function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
function give(st, i) {
  const p = st.players[i], b = st.ball;
  b.owner = i; b.flags = 0; b.x = p.x + Math.cos(p.face) * 0.4; b.y = p.y + Math.sin(p.face) * 0.4;
  b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0; b.spin = 0; b.lastTouch = i; b.lastTeam = p.team;
  st.aux.kickId = -1; st.aux.noOwnT = 0;
  if (p.ctrl < 0 && p.team === 0) { st.players[st.ctrlOf[0]].ctrl = -1; st.ctrlOf[0] = i; p.ctrl = 0; }
}
function park(st, team, y0, keep = []) { for (let k = 1; k < 11; k++) if (!keep.includes(team * 11 + k)) put(st.players[team * 11 + k], 2 + k * 0.8, y0); }
function run(st, sim, n, fn) {
  const evs = [], inp = [createInput(), null];
  for (let t = 0; t < n; t++) {
    inp[0].fire = false; inp[0].fire2 = false; inp[0].mag = 0;
    if (fn?.(t, inp[0]) === 'stop') break;
    for (const e of sim.step(st, inp)) evs.push({ ...e, t });
  }
  return evs;
}
const r2 = (v) => Math.round(v * 100) / 100;

// ---- 1. hold: speed by hold ticks, direction exactness, receiver marking ----
{
  const rows = [];
  for (const ticks of [10, 14, 20, 26, 32, 36]) {
    const { st, sim } = live(3); park(st, 1, 4); park(st, 0, LENGTH - 3, [5]);
    put(st.players[5], CX, 100, UP); give(st, 5);
    put(st.players[6], CX + 7, 80);   // mate 19° off the stick
    const ev = run(st, sim, ticks + 3, (t, o) => { if (t < ticks) inputFromVector(0, -1, true, false, o); });
    const k = ev.find((e) => e.kind === 'kick');
    rows.push({ ticks, ms: Math.round(ticks / 60 * 1000), type: k?.type, v: r2(Math.hypot(st.ball.vx, st.ball.vy)), dirErrDeg: r2((Math.atan2(st.ball.vy, st.ball.vx) - UP) * 180 / Math.PI) });
  }
  out.hold = rows;
}

// ---- 2. lob window sweep (opposite direction pressed d ticks after the kick) ----
function kickThen(hold, after, n = 90, dir = [0, -1], pos = [CX, 100]) {
  const { st, sim } = live(3); park(st, 1, 4); park(st, 0, LENGTH - 3, [5]);
  const ang = Math.atan2(dir[1], dir[0]);
  put(st.players[5], pos[0], pos[1], ang); give(st, 5);
  let k = -1, apex = 0, x0 = 0, y0 = 0, lat = 0, spin = 0;
  const nx = dir[1], ny = -dir[0];          // left normal
  run(st, sim, n, (t, o) => {
    if (k < 0 && st.players[5].act === 'kick') { k = t; x0 = st.ball.x; y0 = st.ball.y; }
    if (k < 0) { inputFromVector(dir[0], dir[1], t < hold, false, o); return; }
    const s = after(t - k); if (s) inputFromVector(s[0], s[1], false, false, o);
    apex = Math.max(apex, st.ball.z); if (Math.abs(st.ball.spin) > Math.abs(spin)) spin = st.ball.spin;
    if (st.ball.owner < 0) lat = ((st.ball.x - x0) * nx + (st.ball.y - y0) * ny) / Math.hypot(dir[0], dir[1]);
  });
  return { apex: r2(apex), lat: r2(lat), spin: r2(spin) };
}
{
  const sweep = [];
  for (const d of [1, 4, 8, 14, 20, 24, 26, 27, 28, 30, 36]) {
    sweep.push({ afterMs: Math.round(d / 60 * 1000), strong: kickThen(30, (t) => (t >= d ? [0, 1] : null)).apex,
      tap: kickThen(3, (t) => (t >= d ? [0, 1] : null)).apex });
  }
  out.lobSweep = { base: kickThen(30, () => null).apex, baseTap: kickThen(3, () => null).apex, sweep };
  // keyboard-realistic: keep holding the kick direction, then press opposite (up+down=neutral) then release up
  out.lobKeyboardHeldThenOpp = kickThen(30, (t) => (t < 6 ? [0, -1] : t < 9 ? null : [0, 1])).apex;
}

// ---- 3. curl: kick in 4 directions, then ±90° (and keyboard diagonal) ----
{
  const dirs = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
  const res = {};
  for (const [nm, d] of Object.entries(dirs)) {
    const left = [d[1], -d[0]], right = [-d[1], d[0]];
    const pos = [CX - d[0] * 20, 100 - d[1] * 20];
    const base = kickThen(25, () => null, 90, d, pos);
    const L = kickThen(25, (t) => (t >= 4 ? left : null), 90, d, pos);
    const R = kickThen(25, (t) => (t >= 4 ? right : null), 90, d, pos);
    const Rdiag = kickThen(25, (t) => (t >= 4 ? [d[0] + right[0], d[1] + right[1]] : null), 90, d, pos);
    const Rtap = kickThen(3, (t) => (t >= 4 ? right : null), 90, d, pos);
    const Rlate = kickThen(25, (t) => (t >= 30 ? right : null), 90, d, pos);
    res[nm] = { baseLat: base.lat, leftLat: L.lat, rightLat: R.lat, rightDiagLat: Rdiag.lat, tapRightLat: Rtap.lat, lateRightLat: Rlate.lat };
  }
  out.curl = res;  // lat > 0 = toward the kicker's left
}

// ---- 4. tap pass in live match states: bot plays, sometimes taps with a stick ----
{
  let agree = 0, disagree = [], n = 0, cone = 0, fallback = 0, free = 0, nearestOverall = 0, done = 0, back = 0, angs = [], dists = [];
  const C = T.gameplay.controls;
  for (let seed = 1; seed <= 30; seed++) {
    const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'GER', humans: [{ team: 0 }, null] })), sim = createSim(T);
    const bot = makeBot(0); let pending = null, tapLeft = 0, stick = null, r = seed * 7919;
    for (let k = 0; k < 60 * 120 && st.phase !== 'end'; k++) {
      let inp = bot(st);
      const i = st.ctrlOf[0], b = st.ball;
      if (pending && ((pending.recv !== undefined && b.owner >= 0) || st.phase !== 'play' || k - pending.k > 300)) {
        if (pending.recv !== undefined && b.owner >= 0 && st.players[b.owner].team === 0 && b.owner !== pending.i) done++;
        pending = null;
      }
      if (tapLeft > 0) { inp = createInput(); inputFromVector(stick[0], stick[1], tapLeft > 1, false, inp); tapLeft--; }
      else if (!pending && st.phase === 'play' && i >= 0 && b.owner === i && !(b.flags & 2) && (k % 97) === 0) {
        r = (r * 1103515245 + 12345) % 2147483648;
        const att = st.half === 1 ? 1 : -1;      // approx: team 0 attacks up in half 0
        const off = ((r / 2147483648) - 0.5) * Math.PI * 1.2;
        const a = Math.atan2(att, 0) + off;
        stick = [Math.cos(a), Math.sin(a)]; tapLeft = 4; inp = createInput(); inputFromVector(stick[0], stick[1], true, false, inp);
        const p = st.players[i];
        // expected (independent): nearest mate within ±45° of the stick; else nearest within 30 m
        let bc = -1, bcd = 1e9, bn = -1, bnd = 1e9;
        for (let j = 1; j < 11; j++) { if (j === i) continue; const q = st.players[j]; const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < C.passMin_m) continue;
          if (d < bnd) { bnd = d; bn = j; }
          let da = Math.abs(Math.atan2(q.y - p.y, q.x - p.x) - a); da = Math.min(da, 2 * Math.PI - da);
          if (da <= Math.PI / 4 && d <= C.passMax_m && d < bcd) { bcd = d; bc = j; } }
        pending = { k, i, bc, bn, bnd, a, p: { x: p.x, y: p.y } };
      }
      const evs = sim.step(st, [inp, null]);
      if (pending && pending.recv === undefined && evs.some((e) => e.kind === 'kick' && e.by === pending.i)) {
        const j = st.aux.passTo; pending.recv = j; n++;
        if (j >= 0) {
          const q = st.players[j], d = Math.hypot(q.x - pending.p.x, q.y - pending.p.y);
          let da = Math.abs(Math.atan2(q.y - pending.p.y, q.x - pending.p.x) - pending.a); da = Math.min(da, 2 * Math.PI - da);
          angs.push(da * 180 / Math.PI); dists.push(d);
          if (da <= Math.PI / 4 + 1e-6) cone++; else { fallback++; if (da > Math.PI / 2) back++; }
          if (j === pending.bn) nearestOverall++;
          if (j === (pending.bc >= 0 ? pending.bc : pending.bn)) agree++; else if (disagree.length < 5) disagree.push({ j, bc: pending.bc, bn: pending.bn });
        } else free++;
      }
    }
  }
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return r2(s[Math.floor(s.length / 2)] ?? NaN); };
  out.tapLive = { agreeWithSpec: agree, disagree, taps: n, toConeMate: cone, fallbackOutsideCone: fallback, fallbackBackwards: back, freeKick: free, nearestOverall, completedToMate: done,
    medAngDeg: med(angs), medDist: med(dists), maxDist: r2(Math.max(...dists)) };
}

// ---- 5. keeper vs scripted human shots by placement ----
{
  const gw = GOAL.halfWidth;
  const cases = {
    central16_corner: { x: CX, y: 16, tx: CX + gw - 0.6, hold: 36 },
    central16_atKeeper: { x: CX, y: 16, tx: CX, hold: 36 },
    angle12_nearPost: { x: CX - 9, y: 12, tx: CX - gw + 0.6, hold: 36 },
    angle12_farPost: { x: CX - 9, y: 12, tx: CX + gw - 0.6, hold: 36 },
    angle12_farPost_curl: { x: CX - 9, y: 12, tx: CX + gw + 1.5, hold: 36, curl: true },
    central24_corner: { x: CX, y: 24, tx: CX + gw - 0.6, hold: 36 },
    central24_corner_half: { x: CX, y: 24, tx: CX + gw - 0.6, hold: 20 },
    central30_corner: { x: CX, y: 30, tx: CX - gw + 0.6, hold: 36 },
  };
  const res = {};
  for (const [nm, c] of Object.entries(cases)) {
    let g = 0, sv = 0, miss = 0;
    for (let s = 0; s < N; s++) {
      const { st, sim } = live(400 + s);
      park(st, 1, LENGTH - 4); park(st, 0, LENGTH - 3, [9]);
      const ax = c.tx - c.x, ay = -c.y, a = Math.atan2(ay, ax);
      put(st.players[9], c.x, c.y, a); give(st, 9);
      let k = -1;
      // curl toward goal: shooter left of goal aiming right-of-far-post → bend left (toward kicker's left = toward goal centre? n = left normal)
      const ln = [Math.sin(a), -Math.cos(a)];
      const ev = run(st, sim, 240, (t, o) => {
        if (k < 0 && st.players[9].act === 'kick') k = t;
        if (k < 0) { if (t <= c.hold) inputFromVector(ax, ay, t < c.hold, false, o); return; }
        if (c.curl && t - k >= 3) inputFromVector(ln[0], ln[1], false, false, o);
      });
      if (ev.some((e) => e.kind === 'goal' && e.team === 0)) g++;
      else if (ev.some((e) => e.kind === 'save')) sv++; else miss++;
    }
    res[nm] = { goals: g, saves: sv, other: miss, n: N, saveRateOnTarget: r2(sv / Math.max(1, sv + g)) };
  }
  out.keeperScripted = res;
}
console.log(JSON.stringify(out, null, 1));
