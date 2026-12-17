// HUD / font logic tests (S7-hud-menus): the embedded font matches the design
// file, glyph coverage for every glyph hud.md names, text width formula, the
// shadow-never-covers-ink rule, and the HUD layer composited over
// ref/soccer_ref.png reproduces ref/locked/hud_mock.png EXACTLY (0 px differ).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodePNG } from '../tools/qa/lib/png.mjs';
import { moduleSource, SRC, OUT } from '../tools/qa/gen-font.mjs';
import { FONT, textWidth, createLayer, drawText, centreX, HOLE, fillRect } from '../src/engine/render/font.js';
import { createPalette } from '../src/engine/render/palette.js';
import { createHud, ARROWS, MARK_SOLID, MARK_HOLLOW } from '../src/game/hud.js';
import { SX, SY, CX, LENGTH } from '../src/game/pitch.js';

const render = JSON.parse(fs.readFileSync(new URL('../data/tuning/render.json', import.meta.url)));
const teams = JSON.parse(fs.readFileSync(new URL('../data/teams.json', import.meta.url)));
const gameplay = JSON.parse(fs.readFileSync(new URL('../data/tuning/gameplay.json', import.meta.url)));

test('embedded font5x7.js is up to date with docs/design/font5x7.txt', () => {
  assert.equal(fs.readFileSync(OUT, 'utf8'), moduleSource(fs.readFileSync(SRC, 'utf8')));
});

test('every glyph is 5x7 and every glyph hud.md names exists', () => {
  for (const [ch, g] of FONT) assert.equal(g.length, 35, ch);
  const need = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,:!?\'-+/()%#<>=_*×…❚✓▶◀';
  for (const ch of need) assert.ok(FONT.has(ch), `glyph ${ch}`);
});

test('text width formula and centring (hud.md §0)', () => {
  assert.equal(textWidth('GOAL!', 3), 87);
  assert.equal(centreX('GOAL!', 3), 117);
  assert.equal(textWidth('SOCCER', 4), 140);
  assert.equal(textWidth('K7M-QX', 3), 105);
  const L = createLayer();
  assert.equal(drawText(L, "37'", 10, 10, 4), 17);
});

test('shadow never overwrites ink of the same string (k = 1 and big text)', () => {
  for (const k of [1, 2, 3, 4]) {
    const L = createLayer();
    drawText(L, 'SOCCER UNITED 0123', 2, 2, 4, { scale: k, outline: k > 1 ? 9 : -1 });
    // every glyph ink pixel must be ink (value 5 = index 4 + 1)
    let ink = 0;
    const str = 'SOCCER UNITED 0123';
    for (let i = 0; i < str.length; i++) {
      const g = FONT.get(str[i]); if (!g) continue;
      for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (g[r * 5 + c]) {
        const x = 2 + 6 * k * i + c * k, y = 2 + r * k;
        if (x >= 320) continue;
        assert.equal(L.px[y * 320 + x], 5, `k${k} ${str[i]} ink at ${x},${y}`); ink++;
      }
    }
    assert.ok(ink > 50);
  }
});

test('edge arrows and markers have the hud.md shapes', () => {
  assert.deepEqual([MARK_SOLID.w, MARK_SOLID.h, MARK_HOLLOW.w, MARK_HOLLOW.h], [7, 4, 7, 4]);
  for (const A of ARROWS) {
    assert.deepEqual([A.r.w, A.r.h, A.l.w, A.l.h], [4, 7, 4, 7]);
    assert.deepEqual([A.u.w, A.u.h, A.d.w, A.d.h], [7, 4, 7, 4]);
    assert.equal(A.u.cells[3], 1, 'up arrow tip at the top centre');
    assert.equal(A.d.cells[3 * 7 + 3], 1, 'down arrow tip at the bottom centre');
  }
});

/** Composite a layer over an RGBA image with a palette. */
function composite(rgba, L, pal) {
  const out = Uint8Array.from(rgba);
  for (let i = 0; i < L.px.length; i++) {
    const v = L.px[i]; if (!v || v === HOLE) continue;
    const c = pal.colours[v - 1]; out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2];
  }
  return out;
}

test('HUD over the ref frame reproduces ref/locked/hud_mock.png exactly', () => {
  const ref = decodePNG(fs.readFileSync(new URL('../ref/soccer_ref.png', import.meta.url)));
  const mock = decodePNG(fs.readFileSync(new URL('../ref/locked/hud_mock.png', import.meta.url)));
  const pal = createPalette(render.palette);
  const T = { gameplay, render };
  const cro = teams.teams.find((t) => t.code === 'CRO'), bra = teams.teams.find((t) => t.code === 'BRA');
  // the mock's holder is the ref scene's WHITE team (names from CRO, D/design-lead)
  const white = { ...cro, kits: { home: { q12: { shirt: '#F0F0F0' } } } };
  const hud = createHud({ T, setup: { teams: [white, bra], kits: ['home', 'home'] }, palette: pal });
  assert.equal(hud.names[9 + 0].length > 0, true);
  const L = createLayer();
  hud.holderAt(L, '9 VIDOVIC', 0);
  hud.clockAt(L, "37'");
  hud.markerAt(L, 0, 177, 94);
  hud.markerAt(L, 1, 211, 69);
  hud.arrowAt(L, 1, 400, 119);           // P2 off the right edge, box top 116
  const img = composite(ref.rgba, L, pal);
  let diff = 0, hudPx = 0;
  for (let i = 0; i < 320 * 256; i++) {
    if (L.px[i]) hudPx++;
    if (img[i * 4] !== mock.rgba[i * 4] || img[i * 4 + 1] !== mock.rgba[i * 4 + 1] || img[i * 4 + 2] !== mock.rgba[i * 4 + 2]) diff++;
  }
  assert.ok(hudPx > 150, `hud drew ${hudPx} px`);
  assert.equal(diff, 0, `${diff} px differ from hud_mock.png`);
});

test('arrow bounding box stays inside x 2..317, y 18..253 on every edge', () => {
  const pal = createPalette(render.palette);
  const hud = createHud({ T: { gameplay, render }, setup: { teams: [teams.teams[0], teams.teams[1]], kits: ['home', 'home'] }, palette: pal });
  for (const [x, y] of [[-50, 100], [500, 100], [160, -40], [160, 400], [-10, -500], [900, 900], [-30, 5], [400, 260]]) {
    for (const k of [0, 1]) {
      const L = createLayer();
      hud.arrowAt(L, k, x, y, 0);
      let x0 = 999, x1 = -1, y0 = 999, y1 = -1;
      for (let i = 0; i < L.px.length; i++) if (L.px[i]) { const px = i % 320, py = (i / 320) | 0; x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); }
      assert.ok(x1 >= 0, `drawn for ${x},${y}`);
      assert.ok(x0 >= 2 && x1 <= 317 && y0 >= 18 && y1 <= 253, `box ${x0}..${x1} × ${y0}..${y1} for ${x},${y}`);
    }
  }
});

test('marker blink: 4/4 for 24 ticks after a switch, then steady; banner and stats from events', () => {
  const pal = createPalette(render.palette);
  const T = { gameplay, render };
  const hud = createHud({ T, setup: { teams: [teams.teams[0], teams.teams[1]], kits: ['home', 'home'] }, palette: pal });
  const mk = (tick, ctrl) => ({
    tick, phase: 'play', phaseT: 5, clock: 30, half: 1, score: [0, 0], aux: { halfLen: 150 },
    ball: { owner: -1, x: 34, y: 55, z: 0 }, ctrlOf: [ctrl, -1],
    players: Array.from({ length: 22 }, (_, i) => ({ x: 34, y: 55, team: i < 11 ? 0 : 1, num: i + 1, act: 'run' })),
  });
  hud.update(mk(0, 9), []);
  hud.update(mk(10, 8), []);             // switch at tick 10
  const vis = [];
  for (let t = 10; t < 40; t++) {
    const st = mk(t, 8), L = createLayer();
    hud.draw(L, { state: st, prev: null, alpha: 1, camPx: [Math.round(34 * SX) - 160, Math.round(55 * SY) - 128] });
    vis.push(L.px.some((v, i) => v === hud.U[0] + 1) ? 1 : 0);
  }
  assert.deepEqual(vis.slice(0, 24), [1, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0]);
  assert.ok(vis.slice(24).every((v) => v === 1));
  const st = mk(50, 8); st.score = [1, 0];
  hud.update(st, [{ kind: 'kick', type: 'shot', team: 0 }, { kind: 'goal', team: 0, scorer: 9, own: 0 }]);
  assert.equal(hud.stats.shots[0], 1);
  assert.equal(hud.stats.scorers.length, 1);
  assert.match(hud._s.banner.line2, /^BRA 1-0 ARG$/);
  const L = createLayer();
  st.tick = 50 + 40; st.phase = 'goal'; st.phaseT = 0.6;
  hud.draw(L, { state: st, prev: null, alpha: 1, camPx: [0, 0] });
  // band rows 96..151 index 7 at the screen edges, 95 / 152 black
  assert.equal(L.px[96 * 320 + 0], 8); assert.equal(L.px[95 * 320 + 319], 4); assert.equal(L.px[152 * 320 + 5], 4);
});

test('HOLE and fillRect clip to the layer', () => {
  const L = createLayer();
  fillRect(L, -10, -10, 3, 3, HOLE);
  assert.equal(L.px[0], HOLE); assert.equal(L.px[3 * 320 + 3], HOLE); assert.equal(L.px[4 * 320 + 4], 0);
  L.clear(); assert.equal(L.px[0], 0); assert.equal(L.used, false);
});

test('stats: ON TARGET never exceeds SHOTS (header / penalty / free-kick goals, saves, rebounds; B3-fix-ui)', () => {
  const pal = createPalette(render.palette);
  const hud = createHud({ T: { gameplay, render }, setup: { teams: [teams.teams[0], teams.teams[1]], kits: ['home', 'home'] }, palette: pal });
  let tick = 0;
  const st = () => ({
    tick: tick++, phase: 'play', phaseT: 5, clock: 30, half: 1, score: [0, 0], aux: { halfLen: 150 },
    ball: { owner: -1, x: 34, y: 55, z: 0 }, ctrlOf: [-1, -1],
    players: Array.from({ length: 22 }, (_, i) => ({ x: 34, y: 55, team: i < 11 ? 0 : 1, num: i + 1, act: 'run' })),
  });
  const seq = [
    [{ kind: 'kick', team: 0, type: 'header' }], [{ kind: 'goal', team: 0, scorer: 9 }],     // header goal
    [{ kind: 'kick', team: 0, type: 'penalty' }], [{ kind: 'goal', team: 0, scorer: 8 }],    // penalty goal
    [{ kind: 'kick', team: 1, type: 'freekick' }], [{ kind: 'save', team: 0 }],               // free kick saved
    [{ kind: 'kick', team: 1, type: 'shot' }], [{ kind: 'save', team: 0 }], [{ kind: 'save', team: 0 }], // save + rebound save w/o new kick
    [{ kind: 'kick', team: 0, type: 'shot' }],                                                 // shot wide
    [{ kind: 'goal', team: 1, scorer: 15, own: true }],                                        // own goal: no shot, not on target
  ];
  for (const ev of seq) hud.update(st(), ev);
  const s = hud.stats;
  for (const k of [0, 1]) assert.ok(s.onTarget[k] <= s.shots[k], `team ${k}: on target ${s.onTarget[k]} > shots ${s.shots[k]}`);
  assert.deepEqual(s.shots, [3, 3]);
  assert.deepEqual(s.onTarget, [2, 3]);
});

test('U1 team-mate edge pips: off-screen mates within range, tap target ringed in the P1 colour (D-U1-front-1)', () => {
  const pal = createPalette(render.palette);
  const T = { gameplay, render, camera: { matePips: { enabled: true, range_m: 45 } } };
  const hud = createHud({ T, setup: { teams: [teams.teams[1], teams.teams[0]], kits: ['home', 'home'] }, palette: pal });   // team 0 not in P1 yellow
  const px = CX, py = LENGTH * 0.6;
  const players = Array.from({ length: 22 }, (_, i) => ({ x: CX, y: 2, vx: 0, vy: 0, face: 0, team: i < 11 ? 0 : 1, num: i + 1, act: 'run', sentOff: false }));
  for (let i = 11; i < 22; i++) players[i].y = LENGTH - 2;
  Object.assign(players[9], { x: px, y: py, face: -Math.PI / 2 });
  Object.assign(players[7], { x: px, y: py - 30 });      // 30 m ahead (up): off-screen top, tap target in the cone
  Object.assign(players[3], { x: px + 20, y: py });      // 20 m right: off-screen right, plain pip
  Object.assign(players[4], { x: px + 4, y: py + 3 });   // 5 m: on screen, no pip
  const st = { tick: 100, phase: 'play', phaseT: 5, clock: 30, half: 1, score: [0, 0], aux: { halfLen: 150 },
    ball: { owner: 9, flags: 0, x: px, y: py - 0.4, z: 0 }, ctrlOf: [9, -1], players };
  const cam = [Math.round(px * SX) - 160, Math.round(py * SY) - 128];
  const count = (L, idx) => L.px.reduce((n, v, i) => n + (i >= 17 * 320 && v === idx + 1 ? 1 : 0), 0);   // below the holder box
  let L = createLayer();
  hud.draw(L, { state: st, prev: null, alpha: 1, camPx: cam });
  const shirt = hud.shirt[0];
  assert.notEqual(shirt, hud.U[0]);
  assert.equal(count(L, shirt), 2 * 9, 'two 3x3 pips (the near mate and the far ones get none)');
  // the tap target (top edge, x ≈ 160): 7x7 ring in the P1 colour around a black ring
  assert.equal(L.px[21 * 320 + 160], shirt + 1); assert.equal(L.px[19 * 320 + 160], 4);
  assert.equal(L.px[18 * 320 + 160], hud.U[0] + 1);
  // the side mate: plain pip on the right edge (x 315), black ring, no P1 ring
  // (row 121: the ray aims at the figure's body, 6 px x worldScale above its feet at row 128)
  assert.equal(L.px[121 * 320 + 315], shirt + 1); assert.equal(L.px[121 * 320 + 317], 4);
  assert.equal(L.px[121 * 320 + 318], 0);
  // U12 (owner): without the ball the pips still show (no tap-target ring); none on the goal screen
  st.ball.owner = 15; L = createLayer();
  hud.draw(L, { state: st, prev: null, alpha: 1, camPx: cam });
  assert.ok(count(L, shirt) > 0, 'pips without the ball');
  assert.equal(L.px[18 * 320 + 160], 0, 'no tap-target ring without the ball');
  st.phase = 'goal'; L = createLayer();
  hud.draw(L, { state: st, prev: null, alpha: 1, camPx: cam });
  assert.equal(count(L, shirt), 0);
  st.phase = 'play';
  // pips: false turns them off
  st.ball.owner = 9; L = createLayer();
  hud.draw(L, { state: st, prev: null, alpha: 1, camPx: cam, pips: false });
  assert.equal(count(L, shirt), 0);
});

test('U15: a CPU mate calling for the ball gets a white ring on his edge pip and a raised hand on screen', () => {
  const pal = createPalette(render.palette);
  const T = { gameplay, render, camera: { matePips: { enabled: true, range_m: 45 } } };
  const hud = createHud({ T, setup: { teams: [teams.teams[1], teams.teams[0]], kits: ['home', 'home'] }, palette: pal });
  const px = CX, py = LENGTH * 0.6;
  const players = Array.from({ length: 22 }, (_, i) => ({ x: CX, y: 2, vx: 0, vy: 0, face: 0, team: i < 11 ? 0 : 1, num: i + 1, act: 'run', sentOff: false, ctrl: -1 }));
  for (let i = 11; i < 22; i++) players[i].y = LENGTH - 2;
  Object.assign(players[9], { x: px, y: py, face: Math.PI, ctrl: 0 });   // facing away from the caller: no tap-target ring on him
  Object.assign(players[3], { x: px + 20, y: py });      // off-screen right, calling
  Object.assign(players[4], { x: px + 4, y: py + 3 });   // on screen, calling
  const st = { tick: 100, phase: 'play', phaseT: 5, clock: 30, half: 1, score: [0, 0], aux: { halfLen: 150 },
    ball: { owner: 9, flags: 0, x: px, y: py - 0.4, z: 0 }, ctrlOf: [9, -1], players };
  const cam = [Math.round(px * SX) - 160, Math.round(py * SY) - 128];
  const call = new Int8Array(22);
  const white = (L) => L.px.reduce((n, v, i) => n + (i >= 17 * 320 && v === 5 ? 1 : 0), 0);   // IDX.WHITE = 4 (+1 in the layer)
  let L = createLayer(); hud.draw(L, { state: st, prev: null, alpha: 1, camPx: cam, call });
  const w0 = white(L);
  call[3] = 1; call[4] = 1;
  L = createLayer(); hud.draw(L, { state: st, prev: null, alpha: 1, camPx: cam, call });
  assert.equal(L.px[121 * 320 + 318], 5, 'white ring around the right-edge pip');
  assert.ok(white(L) > w0 + 20, `pip ring + hand drawn (${w0} → ${white(L)})`);
  st.tick = 115;   // blink: off 14..19 of 20
  L = createLayer(); hud.draw(L, { state: st, prev: null, alpha: 1, camPx: cam, call });
  assert.equal(white(L), w0);
});
