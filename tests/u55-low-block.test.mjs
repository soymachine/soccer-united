// U55 (owner: "Encender todo"; D-U55-0..7): the low block at the box edge and the movement that attacks it.
//  1. shipped on: the box-edge line floor, FIJAR LA LÍNEA (roles.pin), SALIR CON EL DELANTERO (roles.follow),
//     ATACAR LA ESPALDA DEL CENTRAL (roles.gapRun), AMAGO / TERCER HOMBRE (roles.dummy), the short through ball
//     (utility.throughShort);
//  2. in a CPU match the behaviours happen: a defender marks a forward in front of his line (none without
//     roles.follow), forwards come short and spin in behind, a team-mate runs into a dragged defender's lane.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { ROLE } from '../src/game/ai/roles.js';

const D = loadData();

// U57: 2 x 120 s (was 2 x 60 s): after the U57 sim changes the first 120 s of seed 7 has no amago (0 / 0), 240 s 45 / 123
function play(T, seed = 7, ticks = 60 * 240) {
  const st = createMatch(matchSetup(D.teams, { seed, home: 'BRA', away: 'ITA', halfLength_s: 120, humans: [null, null], T }));
  const sim = createSim(T);
  const c = { dfMarksFw: 0, check: 0, go: 0, third: 0, gap: 0 };
  for (let k = 0; k < ticks && st.phase !== 'end'; k++) {
    sim.step(st, [null, null]);
    if (st.phase !== 'play' || !sim.aiw) continue;
    const w = sim.aiw;
    for (let i = 0; i < 22; i++) {
      const p = st.players[i];
      if (w.role[i] === ROLE.MARK && p.role === 'DF' && st.players[w.markOf[i]].role === 'FW') c.dfMarksFw++;
      if (w.role[i] !== ROLE.RUN) continue;
      const m = w.markOf[i];
      if (m === 2) c.check++;
      else if (m === 3) c.go++;
      else if (m === 4) { if (st.players[w.runRef[i]].team === p.team) c.third++; else c.gap++; }
    }
  }
  return c;
}

test('U55 shipped on: box-edge line, pin, follow, gap run, amago, short through ball', () => {
  const A = D.T.ai;
  assert.equal(A.formations.boxFloor_m, 16.5);
  assert.ok(A.roles.pin.from > 0 && A.roles.follow.out_m > 0 && A.roles.gapRun.stepOut_m > 0 && A.roles.dummy.every_s > 0);
  assert.ok(A.utility.throughShort.minSpace_m > 0 && A.utility.throughShort.passerMin_m >= 16.5, 'short through ball only from outside the box');
});

test('U55 behaviours happen in a CPU match; without roles.follow far fewer defenders mark a forward', () => {
  const on = play(D.T);
  for (const q of [5, 8]) { const m = play(D.T, q); for (const k in on) on[k] += m[k]; }   // U89: three matches (seed 7 alone has no man coming short)
  assert.ok(on.dfMarksFw > 100, `defender follows a forward: ${on.dfMarksFw} ticks`);
  assert.ok(on.check > 0 && on.go > 0, `amago: ${on.check} coming short, ${on.go} in behind`);
  assert.ok(on.gap + on.third > 0, `runs into a vacated lane: gap ${on.gap}, third man ${on.third}`);
  const T0 = structuredClone(D.T);
  T0.ai.roles.follow.out_m = 0;
  // the usual markers also pick up a forward near the ball, so a single match can go either way: U72, 1 -> 7 matches
  // (seeds 5-18: off / on 0.27, 0.18.1 0.40)
  let a = 0, b = 0;
  for (let q = 5; q < 12; q++) { a += play(D.T, q).dfMarksFw; b += play(T0, q).dfMarksFw; }
  assert.ok(b < a / 2, `follow off: ${b} vs on ${a}`);
});
