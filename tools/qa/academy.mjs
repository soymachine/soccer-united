#!/usr/bin/env node
// academy.mjs — U25 (R0, docs/research/SIM-REALISM-PLAN.md): deterministic "academies" (the Google Research
// Football idea): fixed match situations played by the CPU on both sides, from a live match state, over
// fixed seeds. Each returns an outcome, so a behaviour change shows up as a changed rate (tests/u25-academy).
//
//   three_v_one   three attackers 28 m out against one defender + the keeper; the rest 45 m away
//   counter       a ball won in the own half with 3 forwards against 2 retreating defenders
//   corner        a ball rolling over the goal line off a defender: the attackers' corner
//   throw_own     a ball rolling over the touchline in the attackers' own half off an opponent: their throw-in
//
//   node tools/qa/academy.mjs [--seeds 12] [--seed0 1] [--only corner]
//
// Every scene: team 0 attacks (the team with the ball / the restart), the sim and both AIs run unchanged;
// the outcome is read for scene.window_s seconds from the hand-over (or from the restart).
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadAll } from './fun.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const { matchSetup } = await imp('src/game/teams.js');
const { createMatch } = await imp('src/game/state.js');
const { createSim } = await imp('src/game/sim.js');
const PITCH = await imp('src/game/pitch.js');
const { attackGoalY } = await imp('src/game/common.js');

/** A live match (kick-off done), CPU vs CPU. */
function liveMatch(T, teams, seed) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ITA', away: 'GER', halfLength_s: 150, humans: [null, null], T, auto: [true, true], offside: true }));
  const sim = createSim(T);
  for (let k = 0; k < 3000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  for (let k = 0; k < 30; k++) sim.step(st, [null, null]);   // a few ticks of play, then the scene is laid out
  return { st, sim };
}

/** Attack-relative frame of team 0: (dx from the centre line across, dg metres from the goal it attacks). */
function frame(st) {
  const gy = attackGoalY(0, st.half), f = gy > PITCH.CY ? 1 : -1;
  return { gy, f, at: (dx, dg) => [PITCH.CX + dx, gy - f * dg] };
}
function put(p, xy, face = 0) { p.x = xy[0]; p.y = xy[1]; p.vx = 0; p.vy = 0; p.act = 'idle'; p.actT = 0; p.face = face; }
function ballTo(st, i) {
  const p = st.players[i], b = st.ball, F = frame(st);
  b.owner = i; b.flags = 0; b.x = p.x; b.y = p.y + F.f * 0.4; b.z = 0; b.vx = b.vy = b.vz = 0; b.spin = 0; b.lastTouch = i; b.lastTeam = p.team;
  clearAux(st);
}
function clearAux(st) { st.aux.kickId = -1; st.aux.noOwnT = 0; st.aux.passTo = -1; st.aux.offRule = 0; }
/** Everybody not named goes `away` metres behind the play (toward team 0's own goal), spread across. */
function clearRest(st, keep, F, dg) {
  let k = 0;
  for (let j = 0; j < 22; j++) {
    if (keep.has(j) || j % 11 === 0) continue;
    put(st.players[j], F.at(-30 + (k++ % 7) * 10, dg + (j < 11 ? 0 : 4)));
  }
}
const faceUp = (F) => (F.f > 0 ? Math.PI / 2 : -Math.PI / 2);

export const SCENES = {
  three_v_one: {
    window_s: 6,
    setup(st) {
      const F = frame(st), A = [9, 10, 8], D = 15, keep = new Set([...A, D]);
      put(st.players[9], F.at(0, 28), faceUp(F)); put(st.players[10], F.at(-12, 22), faceUp(F)); put(st.players[8], F.at(12, 24), faceUp(F));
      put(st.players[D], F.at(0, 20), -faceUp(F));
      put(st.players[11], F.at(0, 1));
      clearRest(st, keep, F, 75);
      ballTo(st, 9);
    },
  },
  counter: {
    window_s: 10,
    setup(st) {
      const F = frame(st), A = [6, 9, 10], keep = new Set([...A, 14, 15]), L = PITCH.LENGTH;
      put(st.players[6], F.at(0, L * 0.6), faceUp(F)); put(st.players[9], F.at(-15, L * 0.55), faceUp(F)); put(st.players[10], F.at(15, L * 0.55), faceUp(F));
      put(st.players[14], F.at(-8, L * 0.5)); put(st.players[15], F.at(8, L * 0.5));
      put(st.players[11], F.at(0, 1));
      clearRest(st, keep, F, L * 0.85);
      ballTo(st, 6);
    },
  },
  corner: {
    window_s: 8, restart: 'corner',
    setup(st) {
      const F = frame(st), b = st.ball;
      b.owner = -1; b.flags = 0; b.x = PITCH.CX + 22; b.y = F.gy - F.f * 1.2; b.z = 0; b.vx = 0; b.vy = F.f * 6; b.vz = 0; b.spin = 0;
      b.lastTouch = 15; b.lastTeam = 1; clearAux(st);
    },
  },
  throw_own: {
    window_s: 6, restart: 'throw',
    setup(st) {
      const F = frame(st), b = st.ball, y = F.gy - F.f * PITCH.LENGTH * 0.7;
      b.owner = -1; b.flags = 0; b.x = 1.2; b.y = y; b.z = 0; b.vx = -6; b.vy = 0; b.vz = 0; b.spin = 0;
      b.lastTouch = 20; b.lastTeam = 1; clearAux(st);
    },
  },
};

/** Play one scene; outcome: shot / goal by team 0, possession lost, ball out, time to the first shot, restart taken. */
export function runScene(T, teams, name, seed) {
  const S = SCENES[name], { st, sim } = liveMatch(T, teams, seed);
  S.setup(st);
  const dt = sim.dt, F = frame(st), sh0 = st.aux.shots0, g0 = st.score[0];
  const o = { scene: name, seed, restart: !S.restart, shot: false, goal: false, lost: false, out: null, keptAfterRestart: null, deepest_m: null, tShot: null, firstTouchTeam: null };
  let t0 = S.restart ? -1 : st.tick, restartTaker = -1, guard = 0;
  while (guard++ < 60 * 40) {
    const ev = sim.step(st, [null, null]);
    for (const e of ev) {
      if (S.restart && e.kind === 'phase' && e.prev === S.restart && e.phase === 'play') { o.restart = true; t0 = st.tick; }
      if (t0 >= 0 && e.kind === 'out' && o.out == null) o.out = e.type;
      if (t0 >= 0 && e.kind === 'kick' && restartTaker < 0) restartTaker = e.by;
      else if (t0 >= 0 && e.kind === 'kick' && o.firstTouchTeam == null && e.by !== restartTaker) o.firstTouchTeam = st.players[e.by].team;
    }
    if (t0 < 0) continue;
    const b = st.ball;
    if (b.owner >= 0 && o.firstTouchTeam == null && b.owner !== restartTaker && restartTaker >= 0) o.firstTouchTeam = st.players[b.owner].team;
    if (b.owner >= 0 && st.players[b.owner].team === 1 && !o.shot) o.lost = true;
    const dg = Math.abs(F.gy - b.y);
    if (st.phase === 'play' && (o.deepest_m == null || dg < o.deepest_m)) o.deepest_m = Math.round(dg * 10) / 10;
    if (!o.shot && st.aux.shots0 > sh0) { o.shot = true; o.tShot = Math.round((st.tick - t0) * dt * 100) / 100; }
    if (st.score[0] > g0) o.goal = true;
    if ((st.tick - t0) * dt >= S.window_s || o.goal || (o.out && o.out !== S.restart && !S.restart) || (o.lost && !o.shot && (st.tick - t0) * dt > 1)) break;
  }
  if (S.restart) o.keptAfterRestart = o.firstTouchTeam === 0;
  return o;
}

/** Rates over seeds. */
export function academy(T, teams, name, seeds, seed0 = 1) {
  const rows = []; for (let s = seed0; s < seed0 + seeds; s++) rows.push(runScene(T, teams, name, s));
  const rate = (f) => Math.round(100 * rows.filter(f).length / rows.length) / 100;
  return {
    scene: name, n: rows.length, restarted: rate((r) => r.restart), shot: rate((r) => r.shot), goal: rate((r) => r.goal), lost: rate((r) => r.lost && !r.shot),
    outOfPlay: rate((r) => r.out != null), directOut: rate((r) => r.out != null && r.firstTouchTeam == null), kept: rows[0].keptAfterRestart == null ? null : rate((r) => r.keptAfterRestart),
    reachedBox: rate((r) => r.deepest_m != null && r.deepest_m <= PITCH.PENALTY_BOX.depth), rows,
  };
}

async function main() {
  const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d; };
  const { T, teams } = loadAll({});
  const names = opt('only', null) ? [opt('only')] : Object.keys(SCENES);
  for (const n of names) {
    const r = academy(T, teams, n, +opt('seeds', 12), +opt('seed0', 1));
    console.log(`${n.padEnd(12)} n ${r.n} | restarted ${r.restarted} | shot ${r.shot} | goal ${r.goal} | lost ${r.lost} | out ${r.outOfPlay} (untouched ${r.directOut}) | kept ${r.kept} | box ${r.reachedBox}`);
    if (a.includes('--rows')) for (const x of r.rows) console.log('   ', JSON.stringify(x));
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
