// U78: handball, the indirect free kick (game/live.js, rules.js) and the PRACTICE challenges (game/challenge.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { matchSetup } from '../src/game/teams.js';
import { createMatch, clone, hashState, createInput, inputFromVector } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { encodeFull, decodeFull } from '../src/net/codec.js';
import { handBall, onlyIndirect } from '../src/game/live.js';
import { rules } from '../src/game/rules.js';
import { createChallenge, CHALLENGES, SERIES, loadBests, saveBest } from '../src/game/challenge.js';
import { attackGoalY } from '../src/game/common.js';
import { CX, attackedEnd, goalLineY } from '../src/game/pitch.js';

const { T, teams } = loadData();
const mk = (seed = 5, o = {}) => createMatch(matchSetup(teams, { seed, home: 'BRA', away: 'ENG', humans: [null, null], halfLength_s: 60, ...o }));
function playing(seed) { const st = mk(seed), sim = createSim(T); while (st.phase !== 'play') sim.step(st, [null, null]); sim.events.length = 0; sim.foulBy = -1; return { st, sim }; }
/** Where the attack of team 0 ends: gy = the goal line, into = into the pitch. */
const ends = (st) => { const e = attackedEnd(0, st.half); return { gy: goalLineY(e), into: e === 0 ? 1 : -1 }; };

test('handball: only an opponent\'s kick at arm height; in the box a penalty, outside a free kick, no victim', () => {
  const { st, sim } = playing(3), { gy, into } = ends(st), b = st.ball;
  st.aux.kickId = 9; st.aux.kickT = 1; b.x = CX + 3; b.y = gy + into * 9; b.z = 1.1;
  const hit = (id, speed = 15) => { sim.foulBy = -1; for (let k = 0; k < 400; k++) if (handBall(sim, st, { id, speed }, id < 11 ? 0 : 1)) return true; return false; };
  assert.equal(hit(8), false, 'a team-mate'); assert.equal(hit(11), false, 'the keeper');
  b.z = 0.2; assert.equal(hit(14), false, 'on the ground'); b.z = 1.1; assert.equal(hit(14, 3), false, 'a slow ball');
  assert.ok(hit(14)); assert.equal(sim.foulKind, 4);
  rules(sim, st);
  assert.equal(st.phase, 'foul'); assert.equal(st.restart.kind, 'penalty'); assert.equal(st.restart.team, 0); assert.equal(st.aux.fsOn, -1);
  assert.ok(sim.events.some((e) => e.kind === 'whistle' && e.why === 'hand'));
  let n = 0; while (st.phase !== 'penalty' && n++ < 1500) sim.step(st, [null, null]);
  assert.equal(st.phase, 'penalty');
});

function indirect() {
  const { st, sim } = playing(4), { gy, into } = ends(st);
  Object.assign(st.players[9], { x: CX + 4, y: gy + into * 9 }); Object.assign(st.players[14], { x: CX + 5, y: gy + into * 9 });
  Object.assign(st.ball, { x: CX + 9, y: gy + into * 14, z: 0, vx: 0, vy: 0, vz: 0, owner: -1 });
  sim.foulBy = 14; sim.foulOn = 9; sim.foulX = CX + 4; sim.foulY = gy + into * 9; sim.foulKind = 1; sim.foulPoss = 0; sim.foulSev = 0.05;
  assert.ok(onlyIndirect(sim, st, 1)); assert.ok(!onlyIndirect(sim, st, 0));
  rules(sim, st);
  return { st, sim, gy, into };
}
test('a light push in the box: an indirect free kick on its spot; the CPU plays it short; the keyframe carries it', () => {
  const { st, sim, gy, into } = indirect();
  assert.equal(st.restart.kind, 'freekick'); assert.equal(st.aux.indir, 1); assert.ok(Math.abs((st.restart.y - gy) * into - 9) < 1e-9);
  const back = mk(9); decodeFull(encodeFull(st), back); assert.equal(back.aux.indir, 1); assert.equal(hashState(back), hashState(st));
  let n = 0; while (st.phase !== 'freekick' && n++ < 1500) sim.step(st, [null, null]);
  for (let i = 12; i < 22; i++) if ((st.aux.fsMask >> i) & 1) assert.ok((st.players[i].y - gy) * into < 1.5 && Math.abs(st.players[i].x - CX) < 4, 'the wall stands on the line');
  let kickEv = null; while (!kickEv && n++ < 3000) kickEv = sim.step(st, [null, null]).find((e) => e.kind === 'kick') || null;
  assert.equal(kickEv.type, 'pass'); assert.equal(st.aux.indir, 0); assert.equal(st.aux.noDirect, kickEv.by + 1);
});
test('a goal straight from an indirect free kick does not count: goal kick', () => {
  const { st, sim, gy, into } = indirect();
  let n = 0; while (st.phase !== 'freekick' && n++ < 1500) sim.step(st, [null, null]);
  while (st.phase === 'freekick' && n++ < 3000) sim.step(st, [null, null]);
  const by = st.aux.noDirect - 1, s = st.score.slice(); assert.ok(by >= 0);
  Object.assign(st.ball, { x: CX, y: gy - into * 0.6, z: 0.3, vx: 0, vy: -into * 5, owner: -1, lastTouch: by, lastTeam: 0 }); sim.events.length = 0; sim.foulBy = -1;
  rules(sim, st);
  assert.deepEqual(st.score, s); assert.equal(st.restart.kind, 'goalkick');
});
test('without the live section there is no handball and every push in the box is a penalty; matches stay deterministic', () => {
  const T2 = structuredClone(T); delete T2.gameplay.live;
  assert.equal(onlyIndirect({ T: T2, foulKind: 1, foulPoss: 0, foulSev: 0 }, null, 1), false);
  const a = mk(21), b = clone(a), sa = createSim(T), sb = createSim(T);
  for (let i = 0; i < 4000; i++) { sa.step(a, [null, null]); sb.step(b, [null, null]); }
  assert.equal(hashState(a), hashState(b));
});

/** A bot for each challenge; returns the finished drill. */
function run(kind, seed = 1) {
  const st = createMatch(matchSetup(teams, { seed, home: 'BRA', away: 'ARG', humans: [{ team: 0 }, null], halfLength_s: 1800 })), sim = createSim(T), d = createChallenge(T, kind);
  let hold = 0, over = 0, results = 0, was = '';
  d.onOver = () => over++;
  for (let t = 0; t < 12000 && !d.info.over; t++) {
    const b = st.ball, p = st.players[Math.max(0, st.ctrlOf[0])]; let dx = 0, dy = 0, fire = false, shoot = false;
    hold = d.mode === 'aim' ? hold + 1 : 0;
    if (hold > 30 && hold < (kind === 'penalty' ? 48 : 66)) { shoot = true; dx = CX + (d.info.n & 1 ? 3.5 : -3.5) - b.x; dy = attackGoalY(0, st.half) - b.y; const l = Math.sqrt(dx * dx + dy * dy); dx /= l; dy /= l; }
    if (d.mode === 'live' && kind === 'keeper') {
      const tt = Math.abs((p.y - b.y) / (b.vy || 1)), L = b.x + b.vx * tt - p.x;
      if (tt < 0.45 && Math.abs(L) > 0.5) { dx = Math.sign(L); fire = t % 6 < 3; } else dx = Math.max(-1, Math.min(1, L));
    }
    sim.step(st, [inputFromVector(dx, dy, fire, false, createInput(), shoot), null]); d.after(sim, st, false);
    if (d.info.last && !was) results++; was = d.info.last;
    if (d.mode === 'aim' || d.mode === 'ready') assert.equal(st.ctrlOf[0], d.me, 'P1 has the taker / keeper / forward');
  }
  assert.ok(d.info.over); assert.equal(over, 1); assert.equal(results, SERIES); assert.equal(d.info.n, SERIES);
  return { d, st, sim };
}
for (const kind of Object.keys(CHALLENGES)) test(`practice ${kind}: ten attempts, one score, the next series on a button`, () => {
  const { d, st, sim } = run(kind);
  if (kind === 'penalty' || kind === 'keeper') assert.ok(d.info.pts >= 200, String(d.info.pts));
  assert.equal(d.info.medal, CHALLENGES[kind].medals.filter((m) => d.info.pts >= m).length);
  for (let i = 0; i < 70; i++) { sim.step(st, [createInput(), null]); d.after(sim, st, false); }
  assert.ok(d.info.over); d.after(sim, st, true); assert.equal(d.info.n, 1); assert.equal(d.info.pts, 0);
});
test('practice: the same seed and inputs give the same score; the best is kept in storage', () => {
  assert.equal(run('penalty', 7).d.info.pts, run('penalty', 7).d.info.pts);
  const m = new Map(), s = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  assert.equal(loadBests(s).cross, 0); saveBest('cross', 300, s); saveBest('cross', 200, s); assert.equal(loadBests(s).cross, 300);
  m.set('su.practice', '{bad'); assert.equal(loadBests(s).keeper, 0);
});
