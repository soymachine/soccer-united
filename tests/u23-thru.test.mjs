// U23 (D-U23-1..3): the free through pass (Y). The ball goes along the stick, the bar sets the distance
// (kicks.thruPass.dist_m), SPRINT held at the release lofts it (a driven lob timed to the runner), the
// receiver is the team-mate who gets to the spot first, and the HUD draws the planned path while Y
// charges (actions.thruPlan, the kick's own plan).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, createInput, inputFromVector } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { thruPlan } from '../src/game/actions.js';
import { barFrac } from '../src/game/kickplan.js';
import { CX, LENGTH, SX, SY } from '../src/game/pitch.js';
import { createHud } from '../src/game/hud.js';
import { createLayer } from '../src/engine/render/font.js';
import { createPalette } from '../src/engine/render/palette.js';

const { T, teams } = loadData();
const R = T.gameplay.kicks.thruPass, C = T.gameplay.controls;

/** Open play, the CPU still, team 0's player 6 human-controlled with the ball at (CX, y) facing up; mate 9 at `mate`. */
function scene(mate = null) {
  const st = createMatch(matchSetup(teams, { seed: 3, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })), sim = createSim(T);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  sim.ai = () => {};
  for (let j = 1; j < 22; j++) { const q = st.players[j]; q.x = 2 + (j % 11); q.y = j < 11 ? LENGTH - 3 : 3; q.vx = q.vy = 0; q.act = 'idle'; }
  const i = 6, p = st.players[i], b = st.ball;
  p.x = CX; p.y = LENGTH / 2 + 10; p.face = -Math.PI / 2; p.vx = p.vy = 0;
  if (mate) { const q = st.players[9]; q.x = mate[0]; q.y = mate[1]; }
  const c0 = st.ctrlOf[0]; if (c0 >= 0) st.players[c0].ctrl = -1; st.ctrlOf[0] = i; p.ctrl = 0; st.ctl[0].switchT = 5;
  b.owner = i; b.flags = 0; b.x = p.x; b.y = p.y - 0.4; b.z = 0; b.vx = b.vy = b.vz = 0; b.lastTouch = i; b.lastTeam = 0;
  st.aux.kickId = -1; st.aux.noOwnT = 0; st.aux.passTo = -1; st.aux.offRule = 0;
  return { st, sim, i };
}
/** Hold Y with the stick (sx, sy) for `hold` ticks (SPRINT too if `spr`), then follow the ball: kick vz, direction, first stop. */
function play(hold, sx, sy, spr = false, mate = null) {
  const { st, sim, i } = scene(mate), b = st.ball, inp = [createInput(), null];
  let k = null;
  for (let t = 0; t < 360; t++) {
    inputFromVector(sx, sy, false, false, inp[0], false, t < hold, spr && t <= hold);
    const ev = sim.step(st, inp);
    const e = ev.find((e) => e.kind === 'kick' && e.by === i);
    if (e && !k) k = { x: b.x, y: b.y, vx: b.vx, vy: b.vy, vz: b.vz, passTo: st.aux.passTo, maxZ: 0 };
    if (k) { k.maxZ = Math.max(k.maxZ, b.z); if (b.owner >= 0 || (b.z <= 0 && Math.hypot(b.vx, b.vy) < 0.5)) break; }
  }
  assert.ok(k, 'kicked');
  k.dist = Math.hypot(b.x - k.x, b.y - k.y);
  return k;
}

test('free through pass: along the stick, not to the nearest mate; the bar sets the distance', () => {
  assert.equal(R.free, true);
  // a mate 25 m up the middle; the stick points up-right at 45°: the ball goes at 45°, not to him
  const k = play(16, 1, -1, false, [CX, LENGTH / 2 - 15]);
  const ang = Math.atan2(k.vy, k.vx) * 180 / Math.PI;
  assert.ok(Math.abs(ang - -45) < 3, `direction ${ang.toFixed(1)}° (stick −45°)`);
  assert.equal(k.vz, 0, 'on the ground');
  const a = play(6, 0, -1), c = play(30, 0, -1);
  assert.ok(c.dist > a.dist + 12, `bar: short ${a.dist.toFixed(1)} m < long ${c.dist.toFixed(1)} m`);
});

test('free through pass: the receiver is the mate who reaches the spot first; ground ball timed to him', () => {
  const k = play(18, 0, -1, false, [CX + 3, LENGTH / 2 - 8]);
  assert.equal(k.passTo, 9, `passTo ${k.passTo}`);
});

test('Y + SPRINT = a lofted through ball, timed to the runner (vz in loft.vz_mps), over a man in the way', () => {
  const k = play(24, 0, -1, true, [CX + 2, LENGTH / 2 - 12]);
  const g1 = T.gameplay.ball.gravity_mps2 / 60 + 0.05;   // (read after the kick tick's own ball step)
  assert.ok(k.vz >= R.loft.vz_mps[0] - g1 && k.vz <= R.loft.vz_mps[1], `vz ${k.vz}`);
  assert.ok(k.maxZ > 2.3, `apex ${k.maxZ.toFixed(2)} m clears a body`);
  assert.equal(k.passTo, 9);
});

test('thruPlan is deterministic and pure (same state → same plan, state untouched)', () => {
  const { st, i } = scene([CX, LENGTH / 2 - 10]);
  const BP = createSim(T).BP, h = JSON.stringify(st.ball);
  const a = [...thruPlan(T, BP, st, i, -Math.PI / 2, 0.5, false)], b = [...thruPlan(T, BP, st, i, -Math.PI / 2, 0.5, false)];
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(st.ball), h);
  const hi = thruPlan(T, BP, st, i, -Math.PI / 2, 0.5, true);
  assert.ok(hi[3] > 0, 'lofted plan has vz');
});

test('HUD: a dotted aim line while Y charges with the ball (slot colour), none without a charge', () => {
  const pal = createPalette(JSON.parse(fs.readFileSync(new URL('../data/tuning/render.json', import.meta.url))).palette);
  const count = (thruT, spr) => {
    const { st, i } = scene();
    st.ctl[0].thruT = thruT; st.ctl[0].aim = -Math.PI / 2; st.ctl[0].prevSpr = spr;
    const p = st.players[i];
    const hud = createHud({ T, setup: matchSetup(teams, { seed: 3, home: 'ENG', away: 'FRA' }), palette: pal });
    const L = createLayer(), cam = [Math.round(SX * p.x) - 160, Math.round(SY * p.y) - 200];
    hud.draw(L, { state: st, prev: null, alpha: 1, camPx: cam, pips: false, BP: createSim(T).BP });
    let n = 0; for (let y = 0; y < 190; y++) for (let x = 140; x < 180; x++) if (L.px[y * 320 + x]) n++;
    return n;
  };
  const f = 0.6 * (C.barTime_s ?? 0.55);
  assert.ok(barFrac(C, f) > 0.5);
  const off = count(-1, false), on = count(f, false), hi = count(f, true);
  assert.ok(on > off + 20, `aim line pixels ${on} vs ${off}`);
  assert.ok(hi > off + 20, `lofted aim line pixels ${hi} vs ${off}`);
});
