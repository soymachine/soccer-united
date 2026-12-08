// u3-front.test.mjs — U3 FRONT (owner items 1, 2, 4, 8 presentation):
//  - the ball view rolls with the elapsed time (updateAt), at a rate matching
//    the speed, not at rest / while held / on a repeated time; ω is capped;
//  - the match view feeds the ball view the sim time (was dt 0 since B3);
//  - render.json turns the rolling-ball ground shadow on (game profile);
//  - referee kit: clear of both teams' shirts for every team pair;
//  - HUD card banner + card in the referee's hand; card whistle pattern;
//  - the attract-demo renderer swap in scenes/game.js (the 'fbo' crash) keeps
//    the old renderer alive until the new demo exists (source check; the live
//    regression is tools/qa/u3-crash.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadData, ROOT } from './helpers/sim-harness.mjs';
import { createBallView } from '../src/game/view/ball.js';
import { BALL_FLAGS } from '../src/game/state.js';
import { pickRefereeKit, KIT_CANDIDATES } from '../src/game/view/referee.js';
import { resolveKits } from '../src/game/view/match.js';
import { createHud, CARD_ROWS, T_CARD } from '../src/game/hud.js';
import { createLayer } from '../src/engine/render/font.js';
import { createPalette } from '../src/engine/render/palette.js';
import { matchSetup } from '../src/game/teams.js';
import { createMatch } from '../src/game/state.js';
import { WHISTLES } from '../src/engine/audio/synth.js';
import { hexToRgb, deltaE } from '../src/engine/math/oklab.js';

const { T, teams } = loadData();
const angle = (q) => 2 * Math.acos(Math.min(1, Math.abs(q[0])));

test('ball view: updateAt rolls at v/R per second, not at rest, held or on the same time', () => {
  const bv = createBallView(T);
  const R = T.render.ball.rollRadius_m;
  const b = { x: 10, y: 10, z: 0, vx: 5, vy: 0, vz: 0, spin: 0, flags: 0 };
  bv.updateAt(b, 1.0);                         // first call: no dt
  assert.equal(angle(bv.ball.rot), 0);
  bv.updateAt(b, 1.0 + 1 / 60);
  const a1 = angle(bv.ball.rot);
  assert.ok(Math.abs(a1 / ((5 / R) / 60) - 1) < 0.01, `one frame at 5 m/s turns ${a1} rad`);
  bv.updateAt(b, 1.0 + 1 / 60);                // same time (paused): no change
  assert.equal(angle(bv.ball.rot), a1);
  // ground roll axis: ω = (−vy, vx, 0)/R → about +y for a ball moving +x
  assert.ok(bv.omega[1] > 0 && Math.abs(bv.omega[0]) < 1e-9);
  // held by the keeper: no roll
  bv.reset(); bv.updateAt(b, 0); b.flags = BALL_FLAGS.HELD; bv.updateAt(b, 1 / 60);
  assert.equal(angle(bv.ball.rot), 0);
  // at rest: no roll
  bv.reset(); b.flags = 0; b.vx = 0; bv.updateAt(b, 0); bv.updateAt(b, 0.5);
  assert.equal(angle(bv.ball.rot), 0);
  // a seek backwards (replay) does not rotate
  bv.reset(); b.vx = 5; bv.updateAt(b, 2); bv.updateAt(b, 1);
  assert.equal(angle(bv.ball.rot), 0);
});

test('ball view: airborne ball keeps turning the way it travels; |ω| capped', () => {
  const bv = createBallView(T);
  const b = { x: 10, y: 10, z: 2, vx: 0, vy: -10, vz: 3, spin: 0, flags: 0 };
  bv.updateAt(b, 0);
  for (let i = 1; i <= 30; i++) bv.updateAt(b, i / 60);
  assert.ok(bv.omega[0] > 0, `ω about +x for a ball flying −y (${bv.omega})`);
  const cap = T.render.ball.maxOmega_radps ?? 34;
  const fast = { ...b, z: 0, vy: -40 };
  bv.updateAt(fast, 31 / 60);
  assert.ok(Math.hypot(...bv.omega) <= cap + 1e-9);
});

test('match view feeds the ball view the elapsed sim time (U3 item 1 root cause)', () => {
  const src = fs.readFileSync(`${ROOT}/src/game/view/match.js`, 'utf8');
  assert.ok(/ballView\.updateAt\(b, \(state\.tick \+ a\) \* simDt/.test(src));
  assert.ok(!/ballView\.update\(b, 0,/.test(src), 'dt 0 never rotates the ball');
});

test('render.json: rolling ball casts a ground shadow (game profile), legacy ref unchanged', () => {
  const S = T.render.shadow;
  assert.equal(S.ballShadowOnGround, true);
  assert.equal(S.ballShadowOnGroundLegacy, false);
  assert.ok(S.ballShadowLift > 0);
});

test('referee kit: ≥ kitClashDE from both outfield shirts for every ordered team pair', () => {
  const list = teams.teams;
  let n = 0, black = 0;
  for (const a of list) for (const b of list) {
    if (a === b) continue;
    const kits = resolveKits(a, b, ['home', 'home']).kits;
    const r = pickRefereeKit([a, b], kits);
    const ref = hexToRgb(r.kit.q12.shirt);
    for (const [t, k] of [[a, kits[0]], [b, kits[1]]]) {
      const s = hexToRgb(t.kits[k].q12?.shirt || t.kits[k].shirt);
      assert.ok(deltaE(ref, s) >= 0.2, `${a.code}-${b.code}: ${r.kit.name} vs ${t.code} ${k}`);
    }
    n++; if (r.kit.name === 'black') black++;
  }
  assert.equal(n, list.length * (list.length - 1));
  assert.ok(black / n > 0.5, `black in ${black}/${n} pairs`);
  assert.equal(KIT_CANDIDATES[0].name, 'black');
});

test('HUD: card banner after the whistle hold, with the player; card in the referee hand', () => {
  const setup = matchSetup(teams, { seed: 3, home: 'BRA', away: 'ARG', humans: [null, null] });
  const state = createMatch(setup);
  const hud = createHud({ T, setup, palette: createPalette(T.render.palette) });
  const L = createLayer(320, 256);
  state.phase = 'freekick';
  hud.update(state, [{ kind: 'card', player: 14, color: 'yellow', team: 1, why: 'reckless', t: state.tick }]);
  const ink = () => { let n = 0; for (let y = CARD_ROWS[0]; y <= CARD_ROWS[1]; y++) for (let x = 0; x < 320; x++) if (L.px[y * 320 + x]) n++; return n; };
  L.clear(); hud.draw(L, { state, prev: state, alpha: 1, camPx: [0, 0], markers: false });
  assert.equal(ink(), 0, 'not before the referee raises the card');
  // U4 (D-U4-front-3): the referee runs to the player first; the banner waits for his raise
  state.tick += Math.round(T.gameplay.referee.whistleHold_s * 60) + 8;
  state.referee.act = 'run'; hud.update(state, []);
  L.clear(); hud.draw(L, { state, prev: state, alpha: 1, camPx: [0, 0], markers: false });
  assert.equal(ink(), 0, 'not while the referee is still running to him');
  state.tick += 60; state.referee.act = 'yellow'; hud.update(state, []);
  state.tick += 8;
  L.clear(); hud.draw(L, { state, prev: state, alpha: 1, camPx: [0, 0], markers: false });
  assert.ok(ink() > 200, `banner ink ${ink()}`);
  assert.deepEqual(hud.stats.cards, [[0, 0], [1, 0]]);
  // the card in the hand: 3×4 ink + outline at the given px
  L.clear(); hud.draw(L, { state, prev: state, alpha: 1, camPx: [0, 0], markers: false, refCard: { on: true, color: 'red', px: [100, 60] } });
  assert.equal(L.px[60 * 320 + 100], 9 + 1, 'red ink (palette 9, layer value index+1)');
  assert.equal(L.px[57 * 320 + 100], 3 + 1, 'black outline');
  state.tick += T_CARD + 60;
  L.clear(); hud.draw(L, { state, prev: state, alpha: 1, camPx: [0, 0], markers: false });
  assert.equal(ink(), 0, 'banner gone');
});

test('audio: a card blows a second long whistle after the foul blast', () => {
  assert.ok(WHISTLES.card && WHISTLES.card[0][0] > WHISTLES.foul[0][1]);
  const d = fs.readFileSync(`${ROOT}/src/game/director.js`, 'utf8');
  assert.ok(/case 'card':.*sound\('whistle', 0, 'card'\)/.test(d));
});

test("scenes/game.js: the attract demo swaps renderers only after the next demo exists ('fbo' crash)", () => {
  const src = fs.readFileSync(`${ROOT}/src/scenes/game.js`, 'utf8');
  const body = src.slice(src.indexOf('async function startDemo'), src.indexOf('function stopDemo'));
  const iAwait = body.indexOf('await createPlay'), iDispose = body.indexOf('oldR.dispose()');
  assert.ok(iAwait > 0 && iDispose > iAwait, 'old demo renderer disposed after the await');
  assert.ok(!/demoR\?\.dispose\(\)/.test(body), 'no dispose of the live demo renderer before the await');
  const r = fs.readFileSync(`${ROOT}/src/engine/render/renderer.js`, 'utf8');
  assert.ok(/if \(disposed\) \{ stats\.disposedFrames\+\+; return; \}/.test(r), 'a disposed renderer is inert');
});
