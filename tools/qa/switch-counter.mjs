// switch-counter.mjs — U9 (D-U9-2) headless measurement of player switching on counter-attacks.
//
//   node tools/qa/switch-counter.mjs [--n 60] [--seed 1] [--json]
//
// Scripted counter-attack scenarios (own LCG, reproducible): team 1 breaks from around the halfway
// line toward team 0's goal with the ball and 2–3 runners; team 0 has 2–4 defenders goal-side
// (scattered) and everybody else behind the play; the human (slot 0, team 0) starts on a forward
// behind the play. The same scripted human plays every scenario in both switch modes:
//   - taps FIRE at 0.1 s (switch), then taps again (≥ 0.4 s apart, max 4) while his player is
//     behind the play (depth < −1 m) or clearly not among the best interceptors;
//   - runs his player toward a point 1.5 m goal-side of the ball (the ball itself when closer than 2 m).
// Modes: 'ttb' = U8 switch (time to the ball + stick), 'action' = U9 (+ goal-side / behind-play terms).
// Metrics per scenario (8 s max):
//   tGood   time until the controlled player is goal-side (depth ≥ −0.5 m) and within 0.4 s of the
//           team's best goal-side time-to-ball (an interceptor), the measured "control of a player who
//           can intercept"; ∞ (8 s) if never
//   taps    FIRE taps used
//   won     team 0 got the ball (possession) before team 1 shot; shot = team 1 shot; tWin time to win
// Also the ASSISTED option (mode 'action' + ctl.assist, no taps at all) as a third column.

import { loadData, matchSetup, makeBot } from '../../tests/helpers/sim-harness.mjs';
import { createMatch, inputFromVector, createInput } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
import { CX, WIDTH, LENGTH } from '../../src/game/pitch.js';
import { ownGoalY } from '../../src/game/common.js';

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const N = +arg('--n', 60), SEED = +arg('--seed', 1), JSON_OUT = args.includes('--json');

function lcg(seed) { let s = seed >>> 0 || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

function put(p, x, y, vx = 0, vy = 0) { p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.face = Math.atan2(vy || 1, vx); p.act = 'idle'; p.actT = 0; }

/** Build scenario k (deterministic from the seed): returns a function that lays it out on a live state. */
function scenario(k) {
  const r = lcg(SEED * 7919 + k * 104729);
  const nDef = 2 + Math.floor(r() * 3), nRun = 2 + Math.floor(r() * 2);
  const bx = 10 + r() * (WIDTH - 20), depth0 = 8 + r() * 25;   // ball: depth0 m into team 0's half
  const defs = [], runs = [], behind = [];
  for (let d = 0; d < nDef; d++) defs.push([4 + r() * (WIDTH - 8), 6 + r() * 30]);      // metres goal-side of the ball (y below)
  for (let d = 0; d < nRun; d++) runs.push([bx + (r() - 0.5) * 30, (r() - 0.5) * 10]);
  for (let d = 0; d < 12; d++) behind.push([4 + r() * (WIDTH - 8), 3 + r() * 25]);      // metres behind the ball
  const hum = 1 + Math.floor(r() * 4);
  return { bx, depth0, defs, runs, behind, hum, nDef, speed: 6 + r() * 3 };
}

function layout(st, sc) {
  const og = ownGoalY(0, st.half), sgn = og > LENGTH / 2 ? 1 : -1;   // + = toward team 0's goal
  const by = LENGTH / 2 + sgn * sc.depth0;
  const clampX = (x) => Math.max(2, Math.min(WIDTH - 2, x));
  // team 1: carrier = 9, runners 8, 10, (7), the rest behind the play
  const car = st.players[11 + 9];
  put(car, clampX(sc.bx), by, 0, sgn * sc.speed);
  const runIds = [11 + 8, 11 + 10, 11 + 7];
  for (let d = 0; d < sc.runs.length; d++) put(st.players[runIds[d]], clampX(sc.runs[d][0]), by + sc.runs[d][1], 0, sgn * sc.speed);
  let bi = 0;
  for (let k = 1; k < 11; k++) { const id = 11 + k; if (id === 11 + 9 || runIds.slice(0, sc.runs.length).includes(id)) continue; const b = sc.behind[bi++ % 12]; put(st.players[id], clampX(b[0]), by - sgn * (b[1] + 5)); }
  // team 0: defenders 1..nDef goal-side, the rest behind the play; keeper on his line
  put(st.players[0], CX, og - sgn * 1);
  bi = 0;
  for (let k = 1; k < 11; k++) {
    const p = st.players[k];
    if (k <= sc.nDef) put(p, clampX(sc.defs[k - 1][0]), by + sgn * sc.defs[k - 1][1], 0, -sgn * 2);
    else { const b = sc.behind[(bi++ + 5) % 12]; put(p, clampX(b[0]), by - sgn * b[1], 0, sgn * 5); }
  }
  // ball with the carrier
  const b = st.ball;
  b.owner = 20; b.flags = 0; b.x = car.x; b.y = car.y + sgn * 0.6; b.z = 0; b.vx = car.vx; b.vy = car.vy; b.vz = 0; b.spin = 0;
  b.lastTouch = 20; b.lastTeam = 1; b.at.t = 1e9;
  car.act = 'dribble'; car.face = sgn > 0 ? Math.PI / 2 : -Math.PI / 2;
  st.aux.kickId = -1; st.aux.noOwnT = 0; st.aux.passTo = -1;
  // human on a forward behind the play (10 - hum % 2 → 9 or 10)
  const h = sc.nDef < 9 ? 11 - sc.hum : 10;
  for (let k = 0; k < 22; k++) st.players[k].ctrl = -1;
  st.ctrlOf[0] = Math.max(sc.nDef + 1, Math.min(10, h)); st.players[st.ctrlOf[0]].ctrl = 0;
  st.ctl[0].switchT = 5;
  return { og, sgn };
}

function runOne(T, teams, sc, mode, assist) {
  T.ai.switching.mode = mode;
  const st = createMatch(matchSetup(teams, { seed: 5, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null], switchAssist: assist }));
  const sim = createSim(T);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  for (let k = 0; k < 30; k++) sim.step(st, [null, null]);
  const { og, sgn } = layout(st, sc);
  const inp = [createInput(), null];
  let taps = 0, lastTap = -100, tapHold = 0, tGood = -1, tWin = -1, shot = false, good = false;
  const kick1 = st.aux.shots1;
  for (let t = 0; t < 480; t++) {
    const i = st.ctrlOf[0], p = st.players[i], b = st.ball;
    // the scripted human: run to 1.5 m goal-side of the ball (or at it)
    const gx = b.x, gy = b.y + sgn * 1.5, d = Math.hypot(b.x - p.x, b.y - p.y);
    if (d < 2) inputFromVector(b.x - p.x, b.y - p.y, false, false, inp[0]);
    else inputFromVector(gx - p.x, gy - p.y, false, false, inp[0]);
    if (!assist) {
      if (tapHold > 0) { inp[0].fire = true; tapHold--; }
      else if (taps < 4 && (t === 6 || (t > 6 && t - lastTap >= 24 && !good && tGood < 0))) { inp[0].fire = true; tapHold = 2; taps++; lastTap = t; }
    }
    sim.step(st, inp);
    // is the controlled player an interceptor now? (ttb of this step: the state it started from)
    {
      const j = st.ctrlOf[0], q0 = st.players[j], bb = st.ball;
      let best = 1e9;
      for (let k = 1; k < 11; k++) { const q = st.players[k]; if ((q.y - bb.y) * sgn >= -0.5 && sim.ttb[k] < best) best = sim.ttb[k]; }
      good = (q0.y - bb.y) * sgn >= -0.5 && sim.ttb[j] <= best + 0.4;
      if (good && tGood < 0 && t >= 1) tGood = (t + 1) / 60;
    }
    if (tWin < 0 && st.ball.owner >= 0 && st.ball.owner < 11) tWin = t / 60;
    if (st.aux.shots1 > kick1 || st.phase === 'goal') { shot = true; break; }
    if (tWin >= 0 || st.phase !== 'play') break;
  }
  return { tGood: tGood < 0 ? 8 : tGood, taps, won: tWin >= 0, shot, tWin };
}

/**
 * Match episodes (--matches k): full CPU-vs-bot matches (tests/helpers makeBot plays team 0) in which,
 * every time team 1 gains the ball while the bot's player is behind the play (depth < −3 m), the bot taps
 * FIRE (2 ticks) whenever its player is not an interceptor and the last tap is ≥ 0.4 s old (max 4 per
 * episode). Per episode: time until the controlled player is an interceptor (as tGood; capped at 6 s or
 * the end of the episode = team 0 regains the ball / a stoppage), taps.
 */
function episodes(T, teams, mode, k) {
  T.ai.switching.mode = mode;
  const eps = [];
  for (let m = 0; m < k; m++) {
    const st = createMatch(matchSetup(teams, { seed: 100 + m, home: ['ENG', 'FRA', 'BRA', 'ITA'][m % 4], away: ['GER', 'SCO', 'MEX', 'ENG'][m % 4], humans: [{ team: 0 }, null], halfLength_s: 120 }));
    const sim = createSim(T), bot = makeBot(0), inp = [null, null];
    let ep = null, prevOwnTeam = -1;
    while (st.phase !== 'end' && st.tick < 30000) {
      const b = st.ball, ownTeam = b.owner >= 0 ? st.players[b.owner].team : -1;
      const sgn = ownGoalY(0, st.half) > b.y ? 1 : -1;
      const i = st.ctrlOf[0], p = st.players[i];
      if (!ep && st.phase === 'play' && ownTeam === 1 && prevOwnTeam !== 1 && (p.y - b.y) * sgn < -3) ep = { t0: st.tick, taps: 0, last: -100, hold: 0, tGood: -1 };
      if (ownTeam >= 0) prevOwnTeam = ownTeam;
      inp[0] = bot(st);
      if (ep) {
        let best = 1e9;
        for (let q = 1; q < 11; q++) if ((st.players[q].y - b.y) * sgn >= -0.5 && sim.ttb[q] < best) best = sim.ttb[q];
        const good = (p.y - b.y) * sgn >= -0.5 && sim.ttb[i] <= best + 0.4;
        if (good && ep.tGood < 0) ep.tGood = (st.tick - ep.t0) / 60;
        if (ep.hold > 0) { inp[0].fire = true; ep.hold--; }
        else if (!good && ep.tGood < 0 && ep.taps < 4 && st.tick - ep.last >= 24 && st.tick - ep.t0 >= 6) { inp[0].fire = true; ep.hold = 2; ep.taps++; ep.last = st.tick; }
        const over = st.phase !== 'play' || ownTeam === 0 || st.tick - ep.t0 >= 360 || ep.tGood >= 0;
        if (over) { eps.push({ tGood: ep.tGood < 0 ? Math.min(6, (st.tick - ep.t0) / 60) : ep.tGood, never: ep.tGood < 0, taps: ep.taps }); ep = null; }
      }
      sim.step(st, inp);
    }
  }
  return eps;
}

const { T, teams } = loadData();
const MATCHES = +arg('--matches', 0);
if (MATCHES > 0) {
  for (const mode of ['ttb', 'action']) {
    const e = episodes(T, teams, mode, MATCHES);
    const m = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const sorted = e.map((x) => x.tGood).sort((x, y) => x - y);
    console.log(`episodes ${mode.padEnd(7)} n ${e.length}  tGood mean ${m(e.map((x) => x.tGood)).toFixed(2)}s median ${sorted[sorted.length >> 1].toFixed(2)}s p90 ${sorted[Math.floor(sorted.length * 0.9)].toFixed(2)}s  never ${e.filter((x) => x.never).length}  taps ${m(e.map((x) => x.taps)).toFixed(2)}`);
  }
  process.exit(0);
}
const modes = [['U8 (ttb)', 'ttb', false], ['U9 action', 'action', false], ['U9 assisted', 'action', true]];
const res = modes.map(() => []);
for (let k = 0; k < N; k++) {
  const sc = scenario(k);
  modes.forEach(([, m, a], j) => res[j].push(runOne(T, teams, sc, m, a)));
}
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
const out = modes.map(([name], j) => {
  const r = res[j];
  return { mode: name, n: r.length, tGoodMean: +mean(r.map((x) => x.tGood)).toFixed(2), tGoodMedian: +median(r.map((x) => x.tGood)).toFixed(2),
    within1s: +(r.filter((x) => x.tGood <= 1).length / r.length).toFixed(2), never: r.filter((x) => x.tGood >= 8).length,
    tapsMean: +mean(r.map((x) => x.taps)).toFixed(2), wonRate: +(r.filter((x) => x.won).length / r.length).toFixed(2),
    shotRate: +(r.filter((x) => x.shot).length / r.length).toFixed(2) };
});
if (JSON_OUT) console.log(JSON.stringify(out));
else for (const o of out) console.log(`${o.mode.padEnd(12)} n ${o.n}  tGood mean ${o.tGoodMean}s median ${o.tGoodMedian}s  ≤1s ${(o.within1s * 100).toFixed(0)}%  never ${o.never}  taps ${o.tapsMean}  won ${(o.wonRate * 100).toFixed(0)}%  shot conceded ${(o.shotRate * 100).toFixed(0)}%`);
