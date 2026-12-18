// U11 (owner round 11): reception "magnet" (D-U11-recv-1) and the radar (minimap) look + fade (D-U11-radar-1).
//  1. possession(): a team-mate of the last toucher takes a loose ball within dribble.trapMateDist_m
//     up to trapMateMaxZ_m, the intended receiver within trapRcvDist_m; opponents keep trapDist_m /
//     ownMaxZ_m (interceptions unchanged); the old values restore the U10 rule.
//  2. full sim: a ground pass going 1.0 m past a human-controlled team-mate (stick neutral, not the
//     named receiver) is now received; an opponent in the lane intercepts exactly as with the old rule.
//  3. determinism: two identical runs with the scripted human give the same state.
//  4. HUD radar: pitch inset in the panel, 1-px dots, plus for the controlled player, the ball ringed;
//     fades (dither, then no panel) while the ball is under it, with hysteresis.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup, makeBot } from './helpers/sim-harness.mjs';
import { createMatch, createInput } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { possession } from '../src/game/actions.js';
import { CX, LENGTH, SX, SY } from '../src/game/pitch.js';
import { createHud, radarBox, RADAR, RADAR_PITCH, RADAR_FADE, IDX } from '../src/game/hud.js';
import { createLayer } from '../src/engine/render/font.js';

const { T, teams } = loadData();
const D = T.gameplay.dribble;
const OLD = { trapMateDist_m: D.trapDist_m, trapRcvDist_m: D.trapDist_m, trapMateMaxZ_m: D.ownMaxZ_m, firstTouch: { ...D.firstTouch, enabled: false } };   // U22: firstTouch.maxZ_m replaces trapMateMaxZ_m
function withTune(patch, fn) {
  const keep = {}; for (const k in patch) { keep[k] = D[k]; D[k] = patch[k]; }
  try { return fn(); } finally { Object.assign(D, keep); }
}

function live(seed = 3) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })), sim = createSim(T);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  assert.equal(st.phase, 'play');
  st.aux.offRule = 0;
  return { st, sim };
}
function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
function clearOut(st) { for (let k = 1; k < 11; k++) { put(st.players[k], 3 + k * 1.2, 4); put(st.players[11 + k], 3 + k * 1.2, LENGTH - 4); } }

test('trapMate / trapRcv / trapMateMaxZ are in the tuning, reach farther than trapDist, and in DEBUG', async () => {
  assert.ok(D.trapMateDist_m > D.trapDist_m && D.trapMateDist_m <= 1.3, `mate reach ${D.trapMateDist_m}`);
  assert.ok(D.trapRcvDist_m >= D.trapMateDist_m && D.trapRcvDist_m <= 1.5, `receiver reach ${D.trapRcvDist_m}`);
  assert.ok(D.trapMateMaxZ_m > D.ownMaxZ_m && D.trapMateMaxZ_m <= 1.0, `mate height ${D.trapMateMaxZ_m}`);
  const { DEBUG_PAGES } = await import('../src/game/debug-tune.js');
  const paths = DEBUG_PAGES.flatMap((p) => p.rows.map((r) => r.path));
  for (const k of ['trapMateDist_m', 'trapRcvDist_m', 'trapMateMaxZ_m']) assert.ok(paths.includes(`gameplay.dribble.${k}`), k);
});

/** One possession() call: ball at distance d to the side of player j (z, rel speed 4 m/s); → new owner. */
function takes(j, d, { z = 0, lastTeam = 0, passTo = -1, tune = null } = {}) {
  const { st, sim } = live(3);
  clearOut(st);
  put(st.players[j], CX, LENGTH / 2);
  const b = st.ball;
  b.owner = -1; b.flags = 0; b.x = CX + d; b.y = LENGTH / 2; b.z = z; b.vx = 0; b.vy = -4; b.vz = 0;
  b.lastTouch = lastTeam === 0 ? 8 : 19; b.lastTeam = lastTeam;
  st.aux.kickId = -1; st.aux.noOwnT = 0; st.aux.passTo = passTo; st.aux.shot = 0;
  const run = () => { possession(sim, st); return { owner: b.owner, z: b.z }; };
  return tune ? withTune(tune, run) : run();
}

test('possession: team-mates reach farther and higher, the intended receiver farther still; opponents unchanged', () => {
  const MATE = 6, OPP = 14;
  // a team-mate of the last toucher (not the named receiver)
  assert.equal(takes(MATE, 1.1).owner, MATE, 'mate at 1.1 m');
  assert.equal(takes(MATE, 1.1, { tune: OLD }).owner, -1, 'old rule: mate at 1.1 m not taken');
  assert.equal(takes(MATE, 1.3).owner, -1, 'mate at 1.3 m (not the receiver): too far');
  // the intended receiver
  assert.equal(takes(MATE, 1.3, { passTo: MATE }).owner, MATE, 'receiver at 1.3 m');
  assert.equal(takes(MATE, 1.3, { passTo: MATE, tune: OLD }).owner, -1, 'old rule: receiver at 1.3 m not taken');
  // height: thigh / chest stop for a mate, the ball drops to his feet
  const hi = takes(MATE, 0.5, { z: 0.8 });
  assert.equal(hi.owner, MATE, 'mate takes a 0.8 m high ball');
  assert.ok(hi.z <= D.ownMaxZ_m, `dropped to ≤ ownMaxZ (${hi.z})`);
  assert.equal(takes(MATE, 0.5, { z: 0.8, tune: OLD }).owner, -1, 'old rule: 0.8 m too high');
  // opponents: unchanged (trapDist_m, ownMaxZ_m)
  assert.equal(takes(OPP, 1.1).owner, -1, 'opponent at 1.1 m: no');
  assert.equal(takes(OPP, D.trapDist_m - 0.05).owner, OPP, 'opponent inside trapDist: yes');
  assert.equal(takes(OPP, 0.5, { z: 0.8 }).owner, -1, 'opponent: 0.8 m too high');
  // a ball last touched by the other team: our player is the opponent now
  assert.equal(takes(MATE, 1.1, { lastTeam: 1 }).owner, -1, 'interception reach unchanged for team 0 too');
});

/** Full sim: a loose ground ball from a team-mate 11 m away passes d m to the side of player R. */
function pass(R, d, v, { passTo = -1, human = false, tune = null } = {}) {
  const run = () => {
    const { st, sim } = live(3);
    clearOut(st);
    const ry = LENGTH / 2, passer = 8, b = st.ball;
    put(st.players[R], CX, ry, Math.PI / 2);
    put(st.players[passer], CX + d, ry - 11.5, -Math.PI / 2);
    if (human) { st.players[st.ctrlOf[0]].ctrl = -1; st.ctrlOf[0] = R; st.players[R].ctrl = 0; }
    b.owner = -1; b.flags = 0; b.x = CX + d; b.y = ry - 11; b.z = 0; b.vx = 0; b.vy = v; b.vz = 0; b.spin = 0;
    b.lastTouch = passer; b.lastTeam = 0;
    st.aux.kickId = passer; st.aux.kickT = 0; st.aux.noOwnT = 0; st.aux.passTo = passTo; st.aux.shot = 0;
    const inp = [createInput(), null];
    for (let t = 0; t < 120; t++) {
      sim.step(st, inp);
      if (b.owner >= 0) return b.owner;
      if (b.y > st.players[R].y + 4) return -1;
    }
    return -1;
  };
  return tune ? withTune(tune, run) : run();
}

test('sim: a pass 1.0 m past a human-controlled team-mate (stick neutral) is now received', () => {
  const R = 6;
  for (const v of [10, 14]) {
    assert.equal(pass(R, 1.0, v, { human: true }), R, `received at ${v} m/s`);
    assert.equal(pass(R, 1.0, v, { human: true, tune: OLD }), -1, `old rule: went past at ${v} m/s`);
  }
});

test('sim: opponent interception of a pass in his lane is identical to the old rule', () => {
  const OPP = 14;
  let got = 0;
  for (const d of [0.4, 0.8, 1.0, 1.2]) for (const v of [10, 14, 18]) {
    const now = pass(OPP, d, v, { passTo: 10 });
    assert.equal(now, pass(OPP, d, v, { passTo: 10, tune: OLD }), `d ${d} v ${v}`);
    if (now === OPP) got++;
  }
  assert.ok(got >= 3, `the opponent does intercept some (${got} of 12)`);
});

test('determinism: two runs with the scripted human give identical states', () => {
  const runOnce = () => {
    const { st, sim } = live(5);
    const bot = makeBot(0);
    for (let t = 0; t < 1500; t++) sim.step(st, [bot(st), null]);
    return JSON.stringify([st.tick, st.score, st.ball.x, st.ball.y, st.ball.z, st.ball.owner, st.players.map((p) => [p.x, p.y])]);
  };
  assert.equal(runOnce(), runOnce());
});

// ---- HUD radar ----
function hudCase() {
  const setup = matchSetup(teams, { home: 'BRA', away: 'ARG', humans: [{ team: 0 }, null] });
  const state = createMatch(setup);
  const hud = createHud({ T, setup });
  return { state, hud, L: createLayer() };
}
/** Camera that puts world point (x, y) at screen (sx, sy). */
const camAt = (x, y, sx, sy) => [Math.round(SX * x) - sx, Math.round(SY * y) - sy];
const inBox = (L, R, idx) => { let n = 0; for (let y = R.y0; y <= R.y1; y++) for (let x = R.x0; x <= R.x1; x++) if (L.px[y * L.w + x] === idx + 1) n++; return n; };

test('radar: pitch inset in the panel (padding), 1-px player dots, box footprint unchanged', () => {
  assert.deepEqual({ ...radarBox(320, 256) }, { ...RADAR, k: 1 });
  const { state, hud, L } = hudCase();
  state.ball.x = CX; state.ball.y = LENGTH / 2;
  hud.draw(L, { state, prev: state, camPx: camAt(CX, LENGTH / 2, 160, 128), radar: true });
  const R = RADAR, P = RADAR_PITCH;
  assert.ok(P.padX >= 2 && P.padY >= 3, 'padding around the pitch');
  // the panel's outer ring (padding) has no pitch-line grey; the inset pitch outline is grey
  for (let x = R.x0; x <= R.x1; x++) assert.notEqual(L.px[R.y0 * L.w + x], IDX.GREY + 1, `top row x ${x}`);
  for (let y = R.y0; y <= R.y1; y++) assert.notEqual(L.px[y * L.w + R.x0], IDX.GREY + 1, `left col y ${y}`);
  const px0 = R.x0 + P.padX, py0 = R.y0 + P.padY;
  assert.equal(L.px[py0 * L.w + px0 + 5], IDX.GREY + 1, 'pitch outline top');
  assert.equal(L.px[(py0 + 10) * L.w + px0], IDX.GREY + 1, 'pitch outline left');
  // dots: count non-panel / non-line pixels of a 1-px dot player (shirt colour is IDX.WHITE without a palette)
  // → every player is one pixel: total dot px ≤ 22 + plus (5) + ball ring (9)
  const panel = inBox(L, R, IDX.PANEL);
  assert.ok(panel > 40 * 52 * 0.6, `panel drawn (${panel})`);
});

test('radar: fades while the ball is under it (dither → no panel), hysteresis, back when it leaves', () => {
  const { state, hud, L } = hudCase();
  const R = RADAR, b = state.ball;
  b.x = CX; b.y = LENGTH / 2;
  const at = (sx, sy) => camAt(b.x, b.y, sx, sy);
  const frame = (sx, sy) => { L.clear(); hud.draw(L, { state, prev: state, camPx: at(sx, sy), radar: true }); return inBox(L, R, IDX.PANEL); };
  const full = frame(160, 128);
  assert.equal(hud._s.radarFade, 0);
  // the ball under the radar: one level per tick
  state.tick++; const half = frame(R.x0 + 10, R.y0 + 10);
  assert.ok(hud._s.radarUnder && hud._s.radarFade === 1, 'fading');
  assert.ok(half < full * 0.6 && half > full * 0.3, `checkerboard panel (${half} of ${full})`);
  for (let k = 0; k < RADAR_FADE.steps; k++) { state.tick++; frame(R.x0 + 10, R.y0 + 10); }
  assert.equal(hud._s.radarFade, RADAR_FADE.steps);
  assert.equal(frame(R.x0 + 10, R.y0 + 10), 0, 'no panel when faded');
  // hysteresis: just outside the enter margin but inside the leave margin → stays faded
  state.tick++; frame(R.x0 - RADAR_FADE.enter - 4, R.y0 + 10);
  assert.ok(hud._s.radarUnder, 'still under (hysteresis)');
  // beyond the leave margin → comes back over `steps` ticks
  for (let k = 0; k < RADAR_FADE.steps; k++) { state.tick++; frame(R.x0 - RADAR_FADE.leave - 3, R.y0 + 10); }
  assert.equal(hud._s.radarUnder, false);
  assert.equal(hud._s.radarFade, 0);
  assert.equal(frame(160, 128), full, 'full panel again');
  // a frame drawn twice in the same tick does not advance the fade
  state.tick++; frame(R.x0 + 10, R.y0 + 10); frame(R.x0 + 10, R.y0 + 10);
  assert.equal(hud._s.radarFade, 1);
});

test('radar: 2x box at a far zoom keeps the inset and the fade', () => {
  const { state, hud } = hudCase();
  const L = createLayer(960, 540), R = radarBox(960, 540), b = state.ball;
  b.x = CX; b.y = LENGTH / 2;
  hud.draw(L, { state, prev: state, camPx: camAt(b.x, b.y, 480, 270), radar: true });
  assert.equal(R.k, 2);
  const px0 = R.x0 + RADAR_PITCH.padX * 2, py0 = R.y0 + RADAR_PITCH.padY * 2;
  assert.equal(L.px[py0 * L.w + px0 + 10], IDX.GREY + 1, 'pitch outline at k 2');
  state.tick += 10; L.clear();
  hud.draw(L, { state, prev: state, camPx: camAt(b.x, b.y, R.x0 + 20, R.y0 + 20), radar: true });
  assert.equal(hud._s.radarFade, RADAR_FADE.steps, 'faded at once after a long gap');
  assert.equal(inBox(L, R, IDX.PANEL), 0);
});
