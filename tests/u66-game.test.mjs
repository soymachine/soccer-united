// U66 (D-U66-1..4): the bigger goal and quicker keepers, a stopped player stands in idle, the boards' brand looks,
// the lofted pass of a fine passer steered a little to the likely receiver.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadData, ROOT } from './helpers/sim-harness.mjs';
import { matchSetup } from '../src/game/teams.js';
import { createMatch, copyInto } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { thruPlan } from '../src/game/actions.js';
import { GOAL, CX, LENGTH, SY } from '../src/game/pitch.js';
import { createPalette } from '../src/engine/render/palette.js';
import { createClipLibrary } from '../src/engine/anim/clip.js';
import { createMatchView } from '../src/game/view/match.js';
import { J } from '../src/engine/anim/skeleton.js';
import { boardGeometry, boardTexels, defineBoardRamps, DEFAULT_ADS, drawPanel, panelWidth } from '../src/engine/render/boards.js';
import { BRANDS, COLOURS, LOGOS, brandStyle } from '../src/engine/render/board-brands.js';

const { T, teams } = loadData();
const read = (p) => JSON.parse(fs.readFileSync(`${ROOT}/${p}`, 'utf8'));

test('the goal is 13.2 x 3.3 m and the keepers react sooner and move quicker', () => {
  assert.equal(GOAL.halfWidth, 6.6); assert.equal(GOAL.crossbarZ, 3.3);
  const K = T.gameplay.keeper;
  assert.ok(K.reactionMul <= 0.65 && K.diveSpeed_mps >= 8.5 && K.moveSpeed_mps >= 7 && K.accelMul > 1);
});

test('a player who stops stands in the idle pose: feet down and side by side', () => {
  const lib = createClipLibrary(Object.fromEntries(fs.readdirSync(`${ROOT}/data/anim`).filter((f) => f.endsWith('.json') && !f.startsWith('_')).map((f) => [f.slice(0, -5), read(`data/anim/${f}`)])));
  const setup = matchSetup(teams, { seed: 7, humans: [null, null], halfLength_s: 90 });
  const st = createMatch(setup), pr = createMatch(setup), sim = createSim(T), view = { characters: [], ball: null };
  const mv = createMatchView({ T, palette: createPalette(T.render.palette), lib, setup }), still = new Array(22).fill(0);
  let n = 0, bad = 0;
  for (let t = 0; t < 4000; t++) {
    copyInto(pr, st); sim.step(st, [null, null]); mv.update(view, st, pr, 1);
    for (let i = 0; i < 22; i++) {
      const p = st.players[i], o = pr.players[i], a = mv.animators[i];
      still[i] = Math.hypot(p.x - o.x, p.y - o.y) * 60 < 0.25 ? still[i] + 1 : 0;
      if (still[i] < 30 || a.action) continue;
      const P = a.pose.P; n++;
      if (Math.abs(P[J.anL * 3 + 2] - P[J.anR * 3 + 2]) > 1 || Math.abs(P[J.anL * 3 + 1] - P[J.anR * 3 + 1]) > 2) bad++;
    }
  }
  assert.ok(n > 2000, `stopped frames ${n}`);
  assert.ok(bad / n < 0.01, `${bad} of ${n} stopped frames in a stride (it was 56 %)`);
});

test('boards: every brand has its own look, all marks well formed, the wall fits between the net and its foot', () => {
  for (const [k, rows] of Object.entries(LOGOS)) { assert.equal(new Set(rows.map((r) => r.length)).size, 1, k); assert.ok(rows.length <= 13 && rows.every((r) => /^[.tacg]+$/.test(r)), k); }
  const looks = new Set();
  for (const [n, b] of Object.entries(BRANDS)) {
    for (const c of [b.g, b.t, b.a, b.c]) assert.ok(c in COLOURS, `${n}: ${c}`);
    assert.ok(b.g !== b.t && LOGOS[b.logo], n); looks.add(JSON.stringify(b));
  }
  assert.equal(looks.size, Object.keys(BRANDS).length);
  for (const n of [...DEFAULT_ADS.top, ...DEFAULT_ADS.bottom]) assert.ok(BRANDS[n], n);
  assert.deepEqual(brandStyle('NEW BRAND'), brandStyle('NEW BRAND'));
  const g = boardGeometry(), pal = createPalette(T.render.palette), ramps = defineBoardRamps(pal), x = boardTexels(g, DEFAULT_ADS, ramps);
  assert.ok(g.rows <= -g.foot[0] - SY * GOAL.depth, 'the wall does not cover the net');
  assert.equal(x.data.length, g.w * g.rows * 2);
  assert.ok(new Set(x.data).size >= 9, 'colours');
  assert.ok(pal.size <= T.render.palette.targetEntries);
  let maxRow = 0; drawPanel((c, r) => { if (r > maxRow) maxRow = r; }, g.rows, 0, 'VOLTARO');
  assert.equal(maxRow, g.rows - 1); assert.ok(panelWidth('VOLTARO') > 60);
});

test('lofted pass: passing 85+ steers a little to the likely receiver; below 85, or with nobody near the aim, it does not', () => {
  const st = createMatch(matchSetup(teams, { seed: 3, home: 'ENG', away: 'FRA' })), sim = createSim(T), LP = T.gameplay.kicks.loftPass, A = LP.assist;
  for (let j = 1; j < 22; j++) { const q = st.players[j]; q.x = 2; q.y = LENGTH - 3; q.vx = q.vy = 0; q.act = 'idle'; }
  const i = 6, p = st.players[i], b = st.ball, up = -Math.PI / 2;
  p.x = b.x = CX; p.y = b.y = LENGTH / 2 + 20; b.owner = i;
  const D = LP.dist_m[0] + (LP.dist_m[1] - LP.dist_m[0]) * 0.5, m = st.players[9];
  const aim = (pas, x, dy) => { p.attr.passing = pas; m.x = CX + x; m.y = b.y - D - dy; const P = thruPlan(T, sim.BP, st, i, up, 0.5, true, new Float64Array(5), LP); return { gap: Math.hypot(P[0] - m.x, P[1] - m.y), dev: Math.hypot(P[0] - CX, P[1] - (b.y - D)) }; };
  const low = aim(8.4, 5, 3), mid = aim(8.5, 5, 3), top = aim(10, 5, 3);
  assert.equal(low.dev < 1e-6, true, 'passing 84: the ball as aimed');
  assert.ok(mid.gap < low.gap - 1.5 && top.gap < mid.gap, `${low.gap} > ${mid.gap} > ${top.gap}`);
  assert.ok(aim(10, 20, 0).dev < 1e-6, 'a mate far from the aim changes nothing');
  assert.ok(aim(10, 7, 0).dev <= D * A.turn_deg[1] * Math.PI / 180 + A.shift_m[1] + 0.01, 'never more than the nudge');
  // the ground through ball is untouched
  const y = thruPlan(T, sim.BP, st, i, up, 0.5, false);
  assert.ok(Math.abs(y[0] - CX) < 1e-9);
});
