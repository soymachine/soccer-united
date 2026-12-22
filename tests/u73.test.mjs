// U73: lines closer on a big pitch, IQ and offside, the wall, the free kick shot, the ban after a red card.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, createInput } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { award } from '../src/game/rules.js';
import { fkPlan, fkNear } from '../src/game/actions.js';
import { fkFrac } from '../src/game/control.js';
import { attackGoalY, attackSign, ownGoalY, atan2 } from '../src/game/common.js';
import { setProfile, pitchPreset, CX, GOAL } from '../src/game/pitch.js';
import * as C from '../src/game/cup.js';

setProfile('default');
const { T, teams } = loadData();
const HUGE = pitchPreset('huge').pitchScale;
const make = (seed, o = {}) => createMatch(matchSetup(teams, { seed, home: 'BRA', away: 'GER', halfLength_s: 150, pitchScale: HUGE, T, humans: [null, null], auto: [true, true], ...o }));

test('HUGE pitch: defenders and forwards about 50 m apart, few men offside with the ball', () => {
  let n = 0, sum = 0, own = 0, off = 0;
  for (const seed of [3, 4, 5]) {
    const st = make(seed), sim = createSim(T);
    for (let i = 0; i < 60 * 150; i++) {
      sim.step(st, [null, null]);
      if (st.phase !== 'play' || i % 30 || st.ball.owner < 0) continue;
      const poss = st.players[st.ball.owner].team;
      for (let t = 0; t < 2; t++) {
        const og = ownGoalY(t, st.half), s = attackSign(t, st.half), q = st.players.slice(t * 11 + 1, t * 11 + 11).filter((p) => !p.sentOff);
        const mean = (r) => { const l = q.filter((p) => p.role === r); return l.reduce((a, p) => a + (p.y - og) * s, 0) / l.length; };
        const g = mean('FW') - mean('DF'); if (Number.isFinite(g)) { sum += g; n++; }
        if (t !== poss) continue;
        const d = st.players.slice((1 - t) * 11, (1 - t) * 11 + 11).filter((p) => !p.sentOff).map((p) => (p.y - og) * s).sort((a, b) => b - a)[1];
        own++; if (q.some((p) => (p.y - og) * s > Math.max(d, (st.ball.y - og) * s, Math.abs(attackGoalY(t, st.half) - og) / 2) + 0.3)) off++;
      }
    }
  }
  assert.ok(sum / n > 42 && sum / n < 57, `DF-FW ${(sum / n).toFixed(1)} m (it was 66)`);
  assert.ok(off / own < 0.13, `somebody offside ${(100 * off / own).toFixed(1)} % of the time`);
});

const kick = (dx, dy, f, o = {}) => {
  const st = make(o.seed ?? 9, { humans: [{ team: 0 }, null] }), sim = createSim(T), inp = createInput();
  for (let i = 0; i < 200; i++) sim.step(st, [inp, null]);
  const gy = attackGoalY(0, st.half);
  award(sim, st, 'freekick', 0, CX + dx, gy + (gy > 1 ? -dy : dy));
  let held = 0, wall = -1, z = NaN, wallHit = false, v = 0, dive = false, end = 'none';
  for (let i = 0; i < 60 * 20; i++) {
    const ready = st.phase === 'freekick' && st.aux.spWait === 0;
    if (ready) st.ctl[0].aim = atan2(gy - st.ball.y, CX + (o.tx ?? 3) - st.ball.x);
    inp.shoot = ready && held++ < Math.max(1, Math.round(f * T.gameplay.kicks.fkShot.barTime_s * 60));
    const py = st.ball.y, ev = sim.step(st, [inp, null]) || [];
    if (st.players[11].act === 'dive') dive = true;
    if (ev.some((e) => e.kind === 'goal')) end = 'goal'; else if (ev.some((e) => e.kind === 'save')) end = 'save';
    if (wall < 0 && ev.some((e) => e.kind === 'kick')) v = Math.hypot(st.ball.vx, st.ball.vy);
    if (wall < 0 && ev.some((e) => e.kind === 'kick')) wall = st.players.slice(12).filter((q) => !q.sentOff && Math.abs(Math.hypot(q.x - st.ball.x, q.y - st.ball.y) - 9.15) < 1.3).length;
    else if (wall >= 0) {
      if (st.ball.lastTouch > 11 && Math.abs(st.ball.y - gy) > dy - 13) wallHit = true;
      if ((py - gy) * (st.ball.y - gy) <= 0) { z = st.ball.z; break; }
      if (st.phase !== 'play' || wallHit || end !== 'none') break;
    }
  }
  return { wall, z, wallHit, v, dive, end };
};

test('free kicks near the area: a wall of 4 or more, a drawn one filled up; the bar goes from the wall to over the bar', () => {
  for (const [dx, dy] of [[0, 18], [-8, 22], [9, 28], [-4, 35]]) {
    const low = kick(dx, dy, 0.25), high = kick(dx, dy, 1);
    assert.ok(low.wall >= 4 && high.wall >= 4, `wall at ${dy} m: ${low.wall}`);
    assert.ok(low.wallHit, `a low one hits the wall (${dy} m)`);
    assert.ok(!high.wallHit && high.z > GOAL.crossbarZ, `a full bar goes over the goal (${dy} m): z ${high.z}`);
  }
  const mid = kick(-8, 22, 0.66);
  assert.ok(!mid.wallHit, 'the middle of the bar clears the wall');
  assert.ok(!(mid.z > GOAL.crossbarZ), 'and comes down under the bar');
});

test('a free kick is hard to score: fast ball, the keeper always goes for it, the middle is his', () => {
  const N = { mid: 0, midGoal: 0, corner: 0, cornerGoal: 0 };
  for (let s = 0; s < 40; s++) {
    const mid = s % 5 === 0, side = s % 2 ? 1 : -1, r = kick(side * 7, 22 + (s % 3), 0.63 + 0.02 * (s % 3), { tx: mid ? 0 : side * 5.6, seed: 40 + s });
    assert.ok(r.v > 31, `speed ${r.v.toFixed(1)} m/s`);
    if (r.end === 'goal') assert.ok(r.dive, `seed ${s}: a goal and he did not dive`);
    if (r.wallHit) continue;
    const k = mid ? 'mid' : 'corner'; N[k]++; if (r.end === 'goal') N[k + 'Goal']++;
  }
  assert.ok(N.mid >= 5 && N.midGoal <= 1, `middle ${N.midGoal}/${N.mid}`);
  assert.ok(N.corner >= 15 && N.cornerGoal > 0 && N.cornerGoal / N.corner <= 0.4, `corner ${N.cornerGoal}/${N.corner}`);   // U74: a better keeper (was up to 55 %)
});

test('the plan: SIMULATION and far kicks keep the old shot; the bar is monotone', () => {
  const st = make(2), o = [0, 0]; st.restart = { kind: 'freekick', team: 0, x: CX, y: attackGoalY(0, st.half) - attackSign(0, st.half) * 25, takerId: 9 };
  assert.ok(fkNear(T, st, 0));
  assert.ok(!fkNear({ gameplay: { kicks: { fkShot: null } } }, st, 0));
  assert.equal(T.gameplay.simulation.overlay.gameplay.kicks.fkShot, null);
  assert.equal(T.gameplay.simulation.overlay.ai.offside.iq, null);
  assert.equal(T.gameplay.simulation.overlay.gameplay.keeper.leapZ_m, null);
  let last = -1; for (let f = 0; f <= 1; f += 0.1) { fkPlan(T, st, 0, f, o); assert.ok(o[1] > last); last = o[1]; }
  assert.equal(fkFrac(T.gameplay.kicks.fkShot, 99), 1);
  st.restart.y = attackGoalY(0, st.half) - attackSign(0, st.half) * 60; assert.ok(!fkNear(T, st, 0));
});

test('a red card costs the next match, only that one, and the team still has 11', () => {
  const TEAMS = JSON.parse(fs.readFileSync(new URL('../data/teams.json', import.meta.url), 'utf8')), esp = TEAMS.teams.find((t) => t.code === 'ESP');
  const cup = C.createCup({ teams: TEAMS, userCode: 'ESP', seed: 7 }), xi = C.startersOf(esp).map((p) => p.num), bad = xi[5];
  const play = (red) => C.recordUserResult(cup, { score: [1, 1], scorers: [], played: xi.map((num) => ({ num, frac: 1, sta: 0.8, ...(num === red ? { red: true } : {}) })) });
  play(bad);
  assert.ok(cup.news.some((l) => l.includes('SENT OFF - MISSES THE NEXT MATCH')));
  const back = C.loadCup(C.serializeCup(cup));
  const t = C.applyCupCondition(back, esp), p = t.players.find((q) => q.num === bad);
  assert.ok(p.cupInj >= 1 && p.cupSus && !p.starter);
  assert.equal(t.players.filter((q) => q.starter).length, 11);
  assert.ok(C.nextUserMatch(cup), 'the next match can be played');
  play(-1);
  assert.equal(cup.cond[bad].sus, undefined);
});
