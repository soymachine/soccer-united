// u72-game.test.mjs — U72 (owner round 72): buffered headers, clean ground passes, slides that knock the ball away, faster bars, the standing steal.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, createInput, inputFromVector, ACTS, hashState, clone } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { stealChance, ballSkip } from '../src/game/actions.js';
import { CLIP_NAMES, createClipLibrary } from '../src/engine/anim/clip.js';

const { T, teams } = loadData(), G = T.gameplay;
/** Open play, everybody far off but the human's player 9 and the CPU's 18 (and whoever `keep` names). */
function scene(seed = 1, keep = []) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })), sim = createSim(T);
  for (let t = 0; t < 2000 && st.phase !== 'play'; t++) sim.step(st, [null, null]);
  assert.equal(st.phase, 'play');
  st.players.forEach((p, i) => { if (i % 11 && i !== 9 && i !== 18 && !keep.includes(i)) { p.x = 2 + (i % 11) * 2; p.y = i < 11 ? 5 : 103; } p.vx = p.vy = 0; p.act = 'idle'; p.actT = 0; });
  if (st.ctrlOf[0] >= 0) st.players[st.ctrlOf[0]].ctrl = -1;
  st.ctrlOf[0] = 9; st.players[9].ctrl = 0;
  Object.assign(st.ball, { z: 0, vx: 0, vy: 0, vz: 0, spin: 0, flags: 0, owner: -1 }); st.aux.passTo = -1; st.aux.noOwnT = 0; st.aux.kickT = 9;
  return { st, sim, p: st.players[9], q: st.players[18], b: st.ball };
}
const put = (p, x, y, face = 0) => { p.x = x; p.y = y; p.face = face; };
/** A lofted ball that comes down to 1.9 m at (40, 40) in F s. */
function loft(sim, b, F = 1.3) { const v = 10; Object.assign(b, { x: 40 - v * F, y: 40, z: 0.3, vx: v, vy: 0, vz: (1.6 + 0.5 * sim.BP.g * F * F) / F, owner: -1, lastTouch: 5, lastTeam: 0 }); }

test('header: SHOOT pressed well before the ball arrives still meets it; held in ctl.shootT, never a charge', () => {
  for (const early of [0.9, 0.5, 0.2]) {
    const { st, sim, p, q, b } = scene(3); put(p, 41.5, 41); put(q, 5, 60); loft(sim, b);
    let hit = -1, waited = false;
    for (let t = 0; t < 110 && hit < 0; t++) {
      const inp = createInput(); inp.shoot = Math.abs(t - Math.round((1.3 - early) * 60)) < 2;
      if (sim.step(st, [inp, null]).some((e) => e.kind === 'kick' && e.by === 9 && (e.type === 'header' || e.type === 'volley'))) hit = t;
      if (st.ctl[0].shootT < -1) waited = true;
    }
    assert.ok(hit > 0, `pressed ${early} s early: no contact`);
    if (early > 0.4) assert.ok(waited, 'the press is kept until the ball comes');
  }
});

test('header: a waiting press survives clone and hash, and is dropped when a rival gets the ball', () => {
  const { st, sim, p, q, b } = scene(3); put(p, 41.5, 41); put(q, 5, 60); loft(sim, b);
  const inp = createInput(); inp.shoot = true; sim.step(st, [inp, null]);
  assert.ok(st.ctl[0].shootT < -1);
  const c = clone(st); assert.equal(hashState(c), hashState(st));
  c.ctl[0].shootT = -1; assert.notEqual(hashState(c), hashState(st), 'hashed');
  b.owner = 18; b.x = 5; b.y = 60; b.z = 0; b.vx = b.vy = b.vz = 0; sim.step(st, [createInput(), null]);
  assert.equal(st.ctl[0].shootT, -1);
});

test('A pass: a marker at the passer\'s feet does not stop the ball', () => {
  let ok = 0;
  for (let s = 1; s <= 6; s++) {
    const { st, sim, p, q, b } = scene(s, [6]), m = st.players[6];
    put(p, 40, 60, -Math.PI / 2); put(m, 40, 42); put(q, 40.35, 58.7); put(st.players[17], 10, 30); put(st.players[16], 70, 30);   // (nobody offside) the mate up the pitch, the rival in between
    Object.assign(b, { x: 40, y: 59.4, owner: 9, lastTouch: 9, lastTeam: 0 }); p.act = 'dribble';
    const inp = createInput(); inputFromVector(0, -1, true, false, inp); sim.step(st, [inp, null]);
    assert.equal(st.aux.passTo, 6); assert.ok(ballSkip({ T }, st) & (1 << 18), 'the ball passes him');
    for (let t = 0; t < 60 && b.owner < 0; t++) sim.step(st, [createInput(), null]);
    if (b.owner === 6) ok++;
  }
  assert.ok(ok >= 5, `${ok} of 6 arrive`);
});

test('slide: the ball comes off it hard and the tackled man does not get it back at once', () => {
  let met = 0, far = 0;
  for (let s = 1; s <= 24; s++) {
    const { st, sim, p, q, b } = scene(s); put(q, 40, 52, 0); put(p, 40.7, 55); q.act = 'dribble';
    Object.assign(b, { x: 40.7, y: 52, owner: 18, lastTouch: 18, lastTeam: 1 });
    let hit = -1, x = 0, y = 0;
    for (let t = 0; t < 60; t++) {
      const inp = createInput(); if (t < 2) inputFromVector(b.x - p.x, b.y - p.y, false, t === 0, inp);
      const ev = sim.step(st, [inp, null]);
      if (hit < 0 && ev.some((e) => e.kind === 'tackle' && e.won && e.slide)) { hit = t; x = b.x; y = b.y; met++; }
      if (hit >= 0 && t === hit + 25) { if (Math.hypot(b.x - x, b.y - y) > 3 && b.owner !== 18) far++; break; }
    }
  }
  assert.ok(met >= 8, `met ${met}`); assert.ok(far >= met * 0.85, `${far} of ${met} fly off`);
});

test('steal: the chance follows where he stands and tackling against dribbling', () => {
  const o = { x: 0, y: 0, face: 0, skCd: 0, stamina: 1, attr: { dribbling: 5 } }, at = (x, y, tackling = 5) => stealChance({ T }, o, { x, y, stamina: 1, attr: { tackling } });
  assert.ok(at(1, 0) > at(0, 1) && at(0, 1) > at(-1, 0), 'front > side > behind');
  assert.ok(at(1, 0, 9) > at(1, 0, 5) && at(1, 0, 5) > at(1, 0, 2), 'better defender');
  for (const v of [at(1, 0, 10), at(-1, 0, 1)]) assert.ok(v >= G.steal.clamp[0] && v <= G.steal.clamp[1]);
});

test('steal: SHOOT next to a carrier = act steal (no slide); won ~ as the chance says; far from him nothing', () => {
  let won = 0, tries = 0; const N = 200;   // U89: more tries, less luck
  for (let s = 1; s <= N; s++) {
    const { st, sim, p, q, b } = scene(s); put(q, 40, 45, Math.PI / 2); put(p, 40, 47, -Math.PI / 2); q.act = 'dribble';   // face to face
    Object.assign(b, { x: 40, y: 45.7, owner: 18, lastTouch: 18, lastTeam: 1 });
    const inp = createInput(); inp.shoot = true;
    let ev = sim.step(st, [inp, null]);
    assert.equal(p.act, 'steal'); tries++;
    for (let t = 0; t < 26; t++) { ev = sim.step(st, [createInput(), null]); assert.notEqual(p.act, 'slide'); if (ev.some((e) => e.kind === 'tackle' && e.by === 9 && e.won && !e.slide)) { won++; break; } }
  }
  assert.ok(won > 0.25 * tries && won < 0.95 * tries, `${won} of ${tries}`);
  const { st, sim, p, q, b } = scene(1); put(q, 40, 52, 0); put(p, 50, 52); q.act = 'dribble'; Object.assign(b, { x: 40.7, y: 52, owner: 18, lastTouch: 18, lastTeam: 1 });
  const inp = createInput(); inp.shoot = true; sim.step(st, [inp, null]); assert.notEqual(p.act, 'steal');
});

test('steal: act and clip are registered (mirror included)', () => {
  assert.equal(ACTS[ACTS.length - 1], 'steal'); assert.ok(ACTS.length <= 40, 'SNAPSHOT anim codes');
  assert.ok(CLIP_NAMES.includes('steal'));
  const lib = createClipLibrary({ steal: JSON.parse(fs.readFileSync(new URL('../data/anim/steal.json', import.meta.url))) });
  assert.deepEqual(lib.errors, {}); assert.ok(lib.get('steal') && lib.get('steal_R'));
});

test('bars: the through / lofted bar fills in 0.4 s or less', () => assert.ok(G.controls.barTime_s <= 0.4 && G.controls.barTime_s >= 0.25));
