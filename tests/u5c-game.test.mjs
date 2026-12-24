// U5c-game: regression tests for the U5c fixes (D-U5c-game-*).
//  - curled CPU shots are counted as shots (they were aimed outside the post and never counted)
//  - difficulty order of the CPU aim: easy > normal > hard (finer on harder levels)
//  - tactics-metrics plays a preset with its own duties (slot indices, not a {tag: id} object)
//  - a mistimed run moves the forward's target smoothly (no jump within a run window)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadData, ROOT } from './helpers/sim-harness.mjs';
import * as TAC from '../src/game/tactics.js';
import { createMatch, createInput } from '../src/game/state.js';
import { matchSetup } from '../src/game/teams.js';
import { createSim } from '../src/game/sim.js';
import { CX, GOAL } from '../src/game/pitch.js';
import { attackGoalY, attackSign } from '../src/game/common.js';
import { formationTarget } from '../src/game/ai/shape.js';

const JSON_T = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tactics.json'), 'utf8'));
const AI_RAW = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tuning/ai.json'), 'utf8'));
const D = loadData();
TAC.attachTactics(D.T, JSON_T);
const T = D.T;

function cpuMatch(seed, home, away, ticks, onTick) {
  const setup = matchSetup(D.teams, { seed, home, away, humans: [null, null], T, halfLength_s: 150 });
  const st = createMatch(setup), sim = createSim(T), idle = createInput();
  for (let k = 0; k < ticks && st.phase !== 'end'; k++) { const evs = sim.step(st, [idle, idle]); onTick?.(st, evs, sim); }
  return st;
}

test('U5c: a curled CPU shot bending back into the mouth counts as a shot (D-U5c-game-1)', () => {
  let curled = 0, counted = 0;
  // U6: + 3 matches (the U6 ball gave 2 qualifying shots in the first 5)
  for (const [seed, h, a] of [[1, 'BRA', 'GER'], [2, 'ENG', 'FRA'], [3, 'ITA', 'ESP'], [4, 'NED', 'ARG'], [5, 'POR', 'BEL'], [6, 'GER', 'ENG'], [7, 'ARG', 'ITA'], [8, 'ESP', 'BRA'],
    [9, 'FRA', 'NED'], [10, 'BEL', 'POR'], [11, 'ITA', 'GER'], [12, 'BRA', 'ARG'],   // U17/R2: + 4 (CPU dribbling moves changed the matches: 2 in the first 8)
    [13, 'GER', 'FRA'], [14, 'ENG', 'ITA'], [15, 'ARG', 'ESP'], [16, 'NED', 'BRA'], [17, 'POR', 'GER'], [18, 'BEL', 'ENG'],
    // U58: + 12 (the foul run-on and the kick-off change moved the matches: 0 qualifying shots in the first 18)
    [19, 'ITA', 'BRA'], [20, 'FRA', 'ARG'], [21, 'ESP', 'GER'], [22, 'ENG', 'NED'], [23, 'BEL', 'FRA'], [24, 'POR', 'ITA'],
    [25, 'GER', 'ESP'], [26, 'ARG', 'ENG'], [27, 'BRA', 'BEL'], [28, 'NED', 'POR'], [29, 'FRA', 'GER'], [30, 'ITA', 'ARG']]) {   // U57: + 6 (35 % faster shots bend less in flight: 1 in the first 12)
    let pend = null;
    cpuMatch(seed, h, a, 9000, (st, evs) => {
      if (pend) {
        const b = st.ball, p = st.players[pend.by], gy = attackGoalY(p.team, st.half), dy = gy - pend.y;
        const off = pend.x + (pend.vx * dy) / pend.vy - CX;
        // a curled shot whose straight line passes outside the post (the old test missed it) and bends back
        // U73: not a diving header with the spin the ball already had (seed 3 tick 1206)
        // U11: not for near-sideways shots (|vx| > 2.5·|vy|): measured a tick into the flight, one tick of
        // curl moves their straight-line crossing by metres (seed 4 tick 6454 after the U11 reception change:
        // vx −36, vy 11 → 12 in the first tick, off −12.5 at the kick vs −9.2 a tick later)
        if (p.act !== 'roll' && Math.abs(b.spin) > 0 && Math.abs(dy) < 30 && Math.abs(off) > GOAL.halfWidth + 2 && Math.abs(pend.vx) <= 2.5 * Math.abs(pend.vy) &&
            // cup merge: −0.75 m margin — the line is measured a tick into the flight (the spin has already bent it),
            // the stat at the kick; seed 8 tick 5186 sat at 9.93 m of a 10.5 m bound here and above it at the kick
            Math.abs(off) < GOAL.halfWidth + 2 + T.ai.carrier.curlMaxBend_m - 1 &&   // U89: − 1 (stronger shots go farther in that tick)
              // U6-fix: seed 8 has a curled FREE KICK (actions.restartKick) that was not counted: fixed in actions.js
            Math.sign(b.spin) * Math.sign(dy) * Math.sign(off) < 0) {
          curled++; if (st.aux.shot > 0) counted++;
        }
        pend = null;
      }
      for (const e of evs) if (e.kind === 'kick' && e.type === 'shot') pend = { by: e.by, x: st.ball.x, y: st.ball.y, vx: st.ball.vx, vy: st.ball.vy };
    });
  }
  assert.ok(curled >= 3, `${curled} curled shots outside the post seen`);
  assert.equal(counted, curled, 'every one of them is counted');
});

test('U5c: CPU aim is finer on harder levels (easy > normal > hard aimSigma)', () => {
  const L = AI_RAW.levels;
  assert.ok(L.easy.aimSigma_deg > L.normal.aimSigma_deg && L.normal.aimSigma_deg > L.hard.aimSigma_deg,
    `aimSigma easy ${L.easy.aimSigma_deg} normal ${L.normal.aimSigma_deg} hard ${L.hard.aimSigma_deg}`);
});

test('U5c: a preset\'s duties by tag resolve to slot indices that differ from the defaults (tactics-metrics)', () => {
  const P = TAC.getPreset(T, 'posesion');
  const def = TAC.dutiesFor(T, P.formation), mine = TAC.dutiesFor(T, P.formation, P.duty);
  assert.ok(Array.isArray(mine) && mine.length === 11 && mine.every((d) => Number.isInteger(d)));
  assert.notDeepEqual(mine, def, 'POSESION plays with IFB / REG / IN / W');
  const setup = matchSetup(D.teams, { seed: 1, home: 'NED', away: 'ITA', humans: [null, null], T, tactics: [P.rec, null], duties: [mine, null], formations: [P.formation, undefined] });
  assert.deepEqual(createMatch(setup).duty[0], mine, 'the state carries them');
});

test('U5c: mistimed runs are smooth — a forward\'s target never jumps past the line within a tick (D-U5c-game-2)', () => {
  const out = new Float64Array(2), prev = new Float64Array(22).fill(NaN), prev0 = new Float64Array(22).fill(NaN);
  let maxJump = 0, early = 0, lastOwner = -1, lastOff = NaN, lastShape = NaN;
  prev.fill(NaN);
  for (const seed of [5, 6, 7, 8]) cpuMatch(seed, 'BRA', 'SCO', 5400, (st, evs, sim) => {
    const ctx = sim;   // createSim returns the sim context
    if (st.phase !== 'play' || st.ball.owner < 0) { prev.fill(NaN); return; }
    const poss = st.players[st.ball.owner].team;
    // the live line jumps when the second-last defender changes or the ball goes back behind it, and
    // the opponents' shape line steps when their line mode switches (DROP / TRAP): the run's limit is
    // keyed to both (as their own defenders' targets are), so restart the comparison there
    const off = ctx.aiw.offLine[poss], shp = ctx.aiw.line[1 - poss];
    if (st.ball.owner !== lastOwner || !(Math.abs(off - lastOff) < 1) || !(Math.abs(shp - lastShape) < 1)) prev.fill(NaN);
    lastOwner = st.ball.owner; lastOff = off; lastShape = shp;
    for (let i = (1 - poss) * 11; i < (1 - poss) * 11 + 11; i++) prev[i] = NaN;   // not attacking this tick
    for (let i = poss * 11 + 1; i < poss * 11 + 11; i++) {
      const p = st.players[i];
      if (p.role !== 'FW' || p.sentOff) continue;
      const O = ctx.AIt[poss].offside, pm = O.earlyRun_pm;
      O.earlyRun_pm = 0; formationTarget(ctx, st, i, poss, out); const y0 = out[1]; O.earlyRun_pm = pm;
      formationTarget(ctx, st, i, poss, out);
      if (ctx.aiw.early[i]) early++;
      // the target with the mistimed run may move no more in a tick than the same forward's target with
      // no mistimed runs (+1.5 m): the U5 run jumped from −holdMargin to +earlyDepth past the line in one
      // tick; the U5c limit drifts there and back over the window. The shape itself still jumps now and
      // then (a counter window ends, a new carrier): that is not the run (and the drift damps it)
      const d = out[1];
      if (!ctx.aiw.early[i]) { prev[i] = NaN; continue; }
      if (!Number.isNaN(prev[i])) maxJump = Math.max(maxJump, Math.abs(d - prev[i]) - Math.abs(y0 - prev0[i]));
      prev[i] = d; prev0[i] = y0;
    }
  });
  assert.ok(early > 50, `${early} forward-ticks in a mistimed run`);
  assert.ok(maxJump < 1.5, `extra target jump from a mistimed run ${maxJump.toFixed(2)} m/tick (U5: a jump to the line + 2.5 m)`);
});
