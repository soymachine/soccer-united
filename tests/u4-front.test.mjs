// u4-front.test.mjs — U4 FRONT (owner items 1–4 presentation; sim contract D-U4-game-0):
//  - animator: holdAt / release / setRate (a clip waits on a key until released);
//  - match view: a 'down' player lies on the fall clip's last ground key for as long as the
//    sim keeps him down, 'getup' plays the get-up keys; a slide's 'down' holds the slide's
//    ground key; a sent-off player is drawn until 2 m past EITHER touchline;
//  - camera pair mode frames the referee and the offender; focus(i, true) follows a sent-off player;
//  - director: 'foul' + referee running to / carding target → pair; 'sendoff' → follow him;
//    after it → a pan back to the ball;
//  - HUD: the card banner starts on the referee's raise (whenever the card event comes);
//  - controls help text names tap = switch, hold = slide.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadData, ROOT } from './helpers/sim-harness.mjs';
import { createClipLibrary } from '../src/engine/anim/clip.js';
import { createAnimator } from '../src/engine/anim/animator.js';
import { createMatchView } from '../src/game/view/match.js';
import { createCamera } from '../src/game/camera.js';
import { createDirector } from '../src/game/director.js';
import { createHud, CARD_ROWS } from '../src/game/hud.js';
import { createLayer } from '../src/engine/render/font.js';
import { createPalette } from '../src/engine/render/palette.js';
import { matchSetup } from '../src/game/teams.js';
import { createMatch, copyInto } from '../src/game/state.js';
import { SX, SY, SZ, WIDTH } from '../src/game/pitch.js';

const read = (p) => JSON.parse(fs.readFileSync(`${ROOT}/${p}`, 'utf8'));
const JSONS = Object.fromEntries(fs.readdirSync(`${ROOT}/data/anim`).filter((f) => f.endsWith('.json') && !f.startsWith('_'))
  .map((f) => [f.slice(0, -5), read(`data/anim/${f}`)]));
const lib = createClipLibrary(JSONS);
const { T, teams } = loadData();
const DT = 1 / 60;

test('animator: holdAt waits on a key until release(); setRate changes the pace', () => {
  const an = createAnimator({ lib, T });
  const fall = lib.get('fall');
  const hold = (fall.events.getup - 0.5) / fall.fps;
  an.play('fall', { holdAt_s: hold });
  for (let k = 0; k < 180; k++) an.update(DT, { speed: 0, face: 0, x: 0, y: 0 });
  assert.equal(an.action, 'fall');
  assert.ok(Math.abs(an.actionTime - hold) < 1e-9, `held at ${an.actionTime}`);
  an.release(); an.setRate(0.5);
  for (let k = 0; k < 30; k++) an.update(DT, { speed: 0, face: 0, x: 0, y: 0 });
  assert.ok(Math.abs(an.actionTime - (hold + 0.25)) < 0.02, `half rate after release: ${an.actionTime}`);
  for (let k = 0; k < 120; k++) an.update(DT, { speed: 0, face: 0, x: 0, y: 0 });
  assert.equal(an.action, null, 'finished after the get-up');
});

function mkView() {
  const setup = matchSetup(teams, { seed: 5, home: 'BRA', away: 'ARG', humans: [null, null] });
  const state = createMatch(setup), prev = createMatch(setup);
  const mv = createMatchView({ T, palette: createPalette(T.render.palette), lib, setup });
  const view = { characters: [], ball: null };
  const tick = (fn) => { copyInto(prev, state); fn?.(); state.tick++; mv.update(view, state, prev, 1); };
  return { state, prev, mv, view, tick, setup };
}

test("match view: 'down' lies on the fall clip's ground key until 'getup', which rises", () => {
  const { state, mv, tick } = mkView();
  const i = 4, p = state.players[i], an = mv.animators[i];
  const fall = lib.get('fall'), groundKey = fall.events.getup - 1;
  tick();
  tick(() => { p.act = 'down'; p.actT = 0; p.actDir = 1.5; });
  for (let k = 0; k < 85; k++) tick(() => { p.actT += DT; });                 // 1.4 s on the floor
  assert.equal(an.action, 'fall');
  assert.equal(Math.floor(an.actionTime * fall.fps + 1e-6), groundKey, 'lying on the last ground key');
  tick(() => { p.act = 'getup'; p.actT = 0; p.actDir = 0.6; });
  let rose = false;
  for (let k = 0; k < 50; k++) { tick(() => { p.actT += DT; }); if (an.action === 'fall' && an.actionTime * fall.fps >= fall.events.getup) rose = true; }
  assert.ok(rose, 'the get-up keys played');
  tick(() => { p.act = 'idle'; p.actT = 0; });
  for (let k = 0; k < 30; k++) tick();
  assert.equal(an.action, null, 'back to locomotion');
});

test("match view: a slide's 'down' holds the slide on its ground key until 'getup'", () => {
  const { state, mv, tick } = mkView();
  const i = 16, p = state.players[i], an = mv.animators[i];
  tick();
  tick(() => { p.act = 'slide'; p.actT = 0; p.actDir = p.face; });
  for (let k = 0; k < 30; k++) tick(() => { p.actT += DT; });
  const name = an.action;                                              // U13: slide or its mirror slide_R (leg on the ball side)
  assert.ok(name === 'slide' || name === 'slide_R', name);
  const sl = lib.get(name);
  tick(() => { p.act = 'down'; p.actT = 0; p.actDir = 2.0; });
  for (let k = 0; k < 100; k++) tick(() => { p.actT += DT; });
  assert.equal(an.action, name);
  assert.equal(Math.floor(an.actionTime * sl.fps + 1e-6), sl.events.getup - 1, 'on the ground key');
  tick(() => { p.act = 'getup'; p.actT = 0; p.actDir = 0.6; });
  for (let k = 0; k < 50; k++) tick(() => { p.actT += DT; });
  assert.equal(an.action, null, 'got up');
});

test('match view: a sent-off player is drawn until 2 m past either touchline', () => {
  const { state, view, tick } = mkView();
  const p = state.players[7];
  p.sentOff = true;
  const drawn = () => view.characters.some((d) => d.objId === 40 + 7);
  tick(() => { p.x = WIDTH - 1; });
  assert.ok(drawn(), 'still on the pitch: drawn (running off)');
  for (let k = 0; k < 4; k++) tick(() => { p.x += 1; });                       // WIDTH + 3
  assert.ok(!drawn(), 'gone past the right touchline');
  tick(() => { p.x = 1; });
  assert.ok(drawn());
  for (let k = 0; k < 4; k++) tick(() => { p.x -= 1; });
  assert.ok(!drawn(), 'gone past the left touchline');
});

test('camera: pair frames the referee and the player; focus(i, true) follows a sent-off player', () => {
  const setup = matchSetup(teams, { seed: 5, home: 'BRA', away: 'ARG', humans: [null, null] });
  const st = createMatch(setup);
  const cam = createCamera(T, { w: 480, h: 270 });
  cam.reset(st);
  const p = st.players[3]; p.x = 20; p.y = 60;
  st.referee.x = 26; st.referee.y = 64;
  cam.pair(3);
  for (let k = 0; k < 600; k++) cam.update(st, DT);
  const cx = cam.x + 240, cy = cam.y + 135;
  assert.ok(Math.abs(cx - 23 * SX) < 30 && Math.abs(cy - (62 * SY - 0.85 * SZ)) < 20, `centre ${cx},${cy}`);
  p.sentOff = true; p.x = 40;
  cam.focus(3, true);
  for (let k = 0; k < 600; k++) cam.update(st, DT);
  assert.equal(cam.mode, 'focus');
  assert.ok(Math.abs(cam.x + 240 - 40 * SX) < 30, 'follows the sent-off player');
  cam.focus(-1);
  assert.equal(cam.mode, 'follow');
});

test("director: 'foul' + referee run/card → pair; 'sendoff' → follow him; then a pan to the ball", () => {
  const setup = matchSetup(teams, { seed: 5, home: 'BRA', away: 'ARG', humans: [null, null] });
  const st = createMatch(setup);
  const cam = createCamera(T, { w: 480, h: 270 });
  cam.reset(st);
  const dir = createDirector({ T, cam });
  st.phase = 'foul'; st.referee.act = 'whistle'; st.referee.target = 6;
  dir.live(st, []);
  assert.equal(cam.mode, 'spot', 'whistle only: the foul spot');
  st.referee.act = 'run'; dir.live(st, []);
  assert.equal(cam.mode, 'pair'); assert.equal(cam.focusId, 6);
  st.referee.act = 'red'; dir.live(st, []);
  assert.equal(cam.mode, 'pair');
  st.phase = 'sendoff'; st.referee.act = 'point'; st.players[6].sentOff = true; dir.live(st, []);
  assert.equal(cam.mode, 'focus'); assert.equal(cam.focusAny, true); assert.equal(cam.focusId, 6);
  st.phase = 'reset'; st.referee.target = -1; dir.live(st, []);
  assert.equal(cam.mode, 'pan', 'back to the ball');
  assert.equal(dir.stats.cardCams, 1); assert.equal(dir.stats.sendOffCams, 1);
});

test('HUD: the card banner starts on the referee raise, also when the card event comes on that tick', () => {
  const setup = matchSetup(teams, { seed: 3, home: 'BRA', away: 'ARG', humans: [null, null] });
  const state = createMatch(setup);
  const hud = createHud({ T, setup, palette: createPalette(T.render.palette) });
  const L = createLayer(320, 256);
  const ink = () => { let n = 0; for (let y = CARD_ROWS[0]; y <= CARD_ROWS[1]; y++) for (let x = 0; x < 320; x++) if (L.px[y * 320 + x]) n++; return n; };
  state.phase = 'foul'; state.tick = 1000;
  state.referee.act = 'yellow';
  hud.update(state, [{ kind: 'card', player: 14, color: 'yellow', team: 1, why: 'reckless', t: state.tick }]);
  hud.update(state, []);
  state.tick += 8;
  L.clear(); hud.draw(L, { state, prev: state, alpha: 1, camPx: [0, 0], markers: false });
  assert.ok(ink() > 200, `banner on 8 ticks after the raise (ink ${ink()})`);
});

test('controls help text: FIRE = switch, B = slide (U57; was tap = switch, hold = slide, owner item 3)', () => {
  const src = fs.readFileSync(`${ROOT}/src/game/menus.js`, 'utf8');
  // U8 (D-U8-1): the help moved to HOW TO PLAY; the switch follows the stick / time to the ball
  // U57 (controls.tackleOnB, owner): B tackles, X heads, FIRE switches on the press
  assert.ok(src.includes("'FIRE: SWITCH, THE STICK PICKS WHO'"));
  assert.ok(src.includes("'B: SLIDE TACKLE  X NEAR THE BALL: STEAL'"));
  const lines = [...src.matchAll(/\['(?:[A-Z ]*)', '([^']+)'\]/g)].map((m) => m[1]);
  for (const l of lines) assert.ok(l.length <= 39, `help line fits 320 px: ${l}`);
});

test('options: RADAR defaults ON (owner item 4); a pre-v2 saved OFF is dropped once, a v2 choice sticks', async () => {
  const { DEFAULT_OPTIONS, loadOptions, saveOptions, OPTIONS_VERSION } = await import('../src/game/menus.js');
  const mem = (v) => { const m = new Map(v ? [['su.options', JSON.stringify(v)]] : []); return { getItem: (k) => m.get(k) ?? null, setItem: (k, s) => m.set(k, s) }; };
  assert.equal(DEFAULT_OPTIONS.radar, true);
  assert.equal(loadOptions(mem(null)).radar, true);
  const old = loadOptions(mem({ radar: false, difficulty: 'hard' }));   // saved by U3 (no ov): radar was the old default
  assert.equal(old.radar, true); assert.equal(old.difficulty, 'hard');
  const st = mem(null);
  saveOptions({ ...DEFAULT_OPTIONS, radar: false }, st);
  assert.equal(JSON.parse(st.getItem('su.options')).ov, OPTIONS_VERSION);
  assert.equal(loadOptions(st).radar, false);
});
