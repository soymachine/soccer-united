// S3 (props, shadows, ball) — SYNTHESIS §2.4–§2.7, §8; DESIGN.md §2.
// Node part: the CPU twins (render/goal.js, render/ball.js, light/sun.js,
// game/view/ball.js) against ref/soccer_ref.png and the locked rules.
// Browser part (skips without Playwright): the GPU passes in the ref scene
// (goal rows 218–255, ball 4×4 exact, GPU == CPU twin) and the pitch scene
// (airborne ball shadow offset, top goal, corner flags).
import './helpers/legacy-profile.mjs';   // U1: locked legacy scale profile
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { serve, launchChromium, ROOT } from './helpers/browser.mjs';
import { decodePNG } from '../tools/qa/lib/png.mjs';
import { PX, SX, SY, SZ } from '../src/game/pitch.js';
import { TILE64 } from '../src/engine/render/passes/pitch.js';
import { bayer2 } from '../src/engine/render/gbuffer.js';
import { createSun, sunInScreenFrame, lights, pointLightShadow } from '../src/engine/light/sun.js';
import { goalGeometry, goalPixel, frameLevels, goalShadowParams, goalShadowCoverage, flagPixel, FLAG } from '../src/engine/render/goal.js';
import { panelAxesView, ballPixel, BALL_DEFAULTS, quatRotate } from '../src/engine/render/ball.js';
import { createBallView } from '../src/game/view/ball.js';

const T = { render: JSON.parse(fs.readFileSync(`${ROOT}/data/tuning/render.json`, 'utf8')) };
const PAL = T.render.palette.base;
const fixture = JSON.parse(fs.readFileSync(`${ROOT}/data/refscene.json`, 'utf8'));
const CAM = fixture.camPx;
const refPng = decodePNG(fs.readFileSync(`${ROOT}/ref/soccer_ref.png`));
const toIdx = (rgba, i) => PAL.findIndex((c) => c[0] === rgba[i * 4] && c[1] === rgba[i * 4 + 1] && c[2] === rgba[i * 4 + 2]);
const REF = new Int8Array(320 * 256).map((_, i) => toIdx(refPng.rgba, i));
const ref = (x, y) => REF[y * 320 + x];

const sun = createSun(T.render.light);
const lv = frameLevels(sun, T.render.light.frameThreshold);
const geo1 = goalGeometry(1);
const GP = goalShadowParams(sun, T.render.shadow);
const RAMP_GOAL = [3, 8, 4];
const CODE = { '.': 0, ',': 1, ':': 2 };

/** CPU twin of the whole frame pixel inside the goal block (no figures): goal over pitch + goal shadow. */
function cpuGoalBlock(sx, sy) {
  const wx = sx + CAM[0], wy = sy + CAM[1];
  const g = goalPixel(geo1, lv, wx, wy);
  if (g) return RAMP_GOAL[g.level];
  const off = PX.grassTileOffset;
  let v = CODE[TILE64[(wy + off[1]) & 63][(wx + off[0]) & 15]];
  if (wy === PX.length && wx >= 0 && wx <= PX.width) v = 4;
  if (goalShadowCoverage(geo1, GP, wx, wy) > bayer2(wx, wy)) v = 7;
  return v;
}
const BLOCK = fixture.score.goalBlock;   // [128, 218, 225, 255]

test('sun: §2.5 offsets, normalisation, night-mode hook', () => {
  assert.ok(Math.abs(sun.perMetre[0] - 0.55) < 1e-9 && Math.abs(sun.perMetre[1] - 0.21) < 1e-9);
  const p = sun.offsetPx(1.8);
  assert.equal(Math.round(p[0]), 7, 'a 1.8 m head lands +7 px right');
  assert.equal(Math.round(p[1]), 2, 'and +2 px down');
  assert.ok(Math.abs(Math.hypot(...sun.dir) - 1) < 1e-12);
  const Lv = sunInScreenFrame(sun.dir);
  assert.ok(Lv[0] < 0 && Lv[1] < 0 && Lv[2] > 0, 'lit from the screen upper-left, facing the viewer');
  assert.equal(lights(T.render.light, sun).length, 1, 'day: the sun only (mask channel R)');
  const night = lights({ ...T.render.light, night: { enabled: true, floodlights: [{ pos_m: [-10, -10, 30] }, { pos_m: [78, -10, 30] }] } });
  assert.deepEqual(night.map((l) => l.channel), [0, 1]);
  const o = [0, 0];
  assert.ok(pointLightShadow([0, 0, 10], 1, 0, 5, o) && Math.abs(o[0] - 2) < 1e-12, 'point light: similar triangles');
});

test('goal frame toon levels from N·L (−x faces lit, +x shaded, bar top lit, underside shaded)', () => {
  assert.deepEqual(lv, [2, 0, 2, 0]);
});

test('goal CPU twin reproduces ref goal rows 218–255 (block ≥ 95%, frame+net rows 218–248 100%)', () => {
  let ok = 0, n = 0, okNet = 0, nNet = 0;
  for (let y = BLOCK[1]; y <= BLOCK[3]; y++) for (let x = BLOCK[0]; x <= BLOCK[2]; x++) {
    const v = cpuGoalBlock(x, y), r = ref(x, y);
    n++; if (v === r) ok++;
    const g = goalPixel(geo1, lv, x + CAM[0], y + CAM[1]);
    if (g) { nNet++; if (RAMP_GOAL[g.level] === r) okNet++; }
  }
  assert.ok(ok / n >= 0.95, `goal block exact ${(100 * ok / n).toFixed(2)}%`);
  assert.equal(okNet, nNet, `every frame/net pixel matches the ref (${okNet}/${nNet})`);
});

test('net shadow carries the 2×2 mesh pattern (ref rows 249–253, mid goal)', () => {
  let ok = 0, n = 0, sh = 0;
  for (let y = 249; y <= 253; y++) for (let x = 150; x <= 200; x++) {
    const wx = x + CAM[0], wy = y + CAM[1];
    const s = goalShadowCoverage(geo1, GP, wx, wy) > bayer2(wx, wy);
    n++; if (s === (ref(x, y) === 7)) ok++; if (s) sh++;
  }
  assert.equal(ok, n, 'pattern identical to the ref');
  assert.ok(Math.abs(sh / n - 0.7) < 0.03, `mesh density ${(sh / n).toFixed(3)} (2 solid rows + 3 rows at 50%)`);
});

test('top goal: frame in front of the net, net above the crossbar (references.md §I2)', () => {
  const g0 = goalGeometry(0);
  assert.equal(g0.crossRow, -18);
  assert.equal(g0.backTop, -3, 'back panel top 21 rows above the line');
  // crossbar row is white across the mouth, the net shows above it (rows −21..−19)
  for (let x = g0.P0; x <= g0.P1 + 1; x++) assert.equal(goalPixel(g0, lv, x, -18).level, 2);
  assert.ok(goalPixel(g0, lv, g0.P0 + 10, -21), 'back panel top row visible above the bar');
  // the frame wins over the (farther) net: posts stay white/black through the panel rows
  assert.equal(goalPixel(g0, lv, g0.P0, -12).level, 2);
  assert.equal(goalPixel(g0, lv, g0.P0 + 1, -12).level, 0);
  // its shadow falls in front of the goal, onto the pitch (y > 0)
  let below = 0;
  for (let y = 1; y < 10; y++) for (let x = g0.P0; x < g0.P1 + 20; x++) if (goalShadowCoverage(g0, GP, x, y) > 0) below++;
  assert.ok(below > 100, `top-goal shadow on the pitch: ${below} px`);
});

test('corner flag: 11-px pole (lit/shaded columns) + 4×3 pennant', () => {
  let pole = 0, pennant = 0;
  for (let y = -15; y <= 2; y++) for (let x = -2; x <= 8; x++) {
    const p = flagPixel(lv, 0, 0, x, y);
    if (!p) continue;
    if (p.ramp === 'flag') pennant++; else pole++;
  }
  assert.equal(pennant, FLAG.pennantW * FLAG.pennantH);
  assert.equal(pole, FLAG.poleRows * 2 - FLAG.pennantH, 'two pole columns, the +x one hidden by the pennant at the top');
  assert.equal(flagPixel(lv, 0, 0, 0, -5).level, 2);
  assert.equal(flagPixel(lv, 0, 0, 1, -5).level, 0);
  assert.equal(Math.round(FLAG.height_m * SZ), FLAG.poleRows, '1.5 m pole = 11 px');
});

test('ball: identity rotation gives the ref 4×4 pattern exactly; rotation rolls it', () => {
  const cfg = { ...BALL_DEFAULTS, ...T.render.ball };
  const Lv = sunInScreenFrame(sun.dir);
  const draw = (q) => { const ax = panelAxesView(q); const rows = []; for (let j = 0; j < 4; j++) { let s = ''; for (let i = 0; i < 4; i++) s += '.WgB'[ballPixel(i, j, ax, Lv, cfg) + 1]; rows.push(s); } return rows; };
  const want = T.render.ball.pattern.map((r) => r.replace(/#/g, 'B'));
  assert.deepEqual(draw([1, 0, 0, 0]), want);
  // vs the ref pixels at the fixture box
  const [x0, y0] = fixture.ball.refBBox, CH = { 4: 'W', 8: 'g', 3: 'B' };
  const refRows = [0, 1, 2, 3].map((j) => [0, 1, 2, 3].map((i) => CH[ref(x0 + i, y0 + j)] || '.').join(''));
  assert.deepEqual(draw([1, 0, 0, 0]), refRows);
  // a quarter turn about y (rolling along +x) changes the panels but keeps the 12-px disc
  const h = Math.SQRT1_2, r = draw([h, 0, h, 0]);
  assert.notDeepEqual(r, want);
  assert.equal(r.join('').replace(/\./g, '').length, 12);
});

test('ball shadow: airborne offset 0.55·z·SX px right, 0.21·z·SY px down; hidden at z = 0', () => {
  const o = [0, 0];
  for (const z of [0.5, 1.5, 3]) {
    sun.shadowPx(30, 100, z, o);
    assert.ok(Math.abs(o[0] - SX * 30 - 0.55 * z * SX) < 1e-9);
    assert.ok(Math.abs(o[1] - SY * 100 - 0.21 * z * SY) < 1e-9);
  }
  sun.shadowPx(30, 100, 0, o);
  assert.equal(o[0], SX * 30);
});

test('view/ball.js: rolling integrates the rotation (angle = distance / rollRadius)', () => {
  const bv = createBallView(T);
  const b = { x: 0, y: 0, z: 0, vx: 2, vy: 0, spin: 0 };
  for (let i = 0; i < 30; i++) bv.update(b, 1 / 120);          // 0.25 s at 2 m/s = 0.5 m
  const q = bv.ball.rot, R = T.render.ball.rollRadius_m;
  const ang = 2 * Math.acos(Math.min(1, Math.abs(q[0])));
  assert.ok(Math.abs(ang - 0.5 / R) < 0.02, `roll angle ${ang.toFixed(3)} vs ${(0.5 / R).toFixed(3)}`);
  // rolling toward +x turns the top of the ball toward +x (rotation about +y)
  const top = quatRotate([Math.cos(0.1), 0, Math.sin(0.1), 0], [0, 0, 1]);
  const q1 = createBallView(T); q1.update({ x: 0, y: 0, z: 0, vx: 1, vy: 0 }, 0.2 * R);
  const t1 = quatRotate(q1.ball.rot, [0, 0, 1]);
  assert.ok(t1[0] > 0 && top[0] > 0, 'top moves forward');
});

// ---------------------------------------------------------------------------
// Browser (GPU) checks
// ---------------------------------------------------------------------------
async function openPage(browser, url) {
  const page = await browser.newPage({ viewport: { width: 640, height: 512 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 20000 });
  await page.waitForFunction(() => window.__SU.renderer?.stats.frames > 2, null, { timeout: 20000 });
  return { page, errors };
}
const lowResIdx = async (page) => {
  const px = await page.evaluate(() => Array.from(__SU.renderer.readLowRes()));
  return new Int8Array(320 * 256).map((_, i) => toIdx(px, i));
};

test('GPU: ref scene goal block ≥ 90% exact, GPU == CPU twin on goal pixels, ball 4×4 exact', async (t) => {
  const browser = await launchChromium();
  if (!browser) { t.skip('Playwright/Chromium unavailable'); return; }
  const srv = await serve();
  try {
    const { page, errors } = await openPage(browser, `${srv.url}/index.html?scene=ref&seed=1`);
    assert.deepEqual(errors, []);
    const passes = await page.evaluate(() => __SU.renderer.passes.map((p) => p.name));
    for (const n of ['shadow', 'props', 'ball']) assert.ok(passes.includes(n), `pass ${n}`);
    assert.ok(passes.indexOf('shadow') < passes.indexOf('pitch'), 'shadow runs before pitch');
    const img = await lowResIdx(page);
    const at = (x, y) => img[y * 320 + x];
    // figure boxes are excluded from the twin comparison (characters are S2's)
    const inFig = (x, y) => fixture.figures.some((f) => x >= f.refBBox[0] - 1 && x <= f.refBBox[2] + 1 && y >= f.refBBox[1] - 1 && y <= f.refBBox[3] + 1);
    let ok = 0, n = 0, twin = 0, nt = 0;
    for (let y = BLOCK[1]; y <= BLOCK[3]; y++) for (let x = BLOCK[0]; x <= BLOCK[2]; x++) {
      n++; if (at(x, y) === ref(x, y)) ok++;
      if (!inFig(x, y)) { nt++; if (at(x, y) === cpuGoalBlock(x, y)) twin++; }
    }
    assert.ok(ok / n >= 0.9, `goal block exact ${(100 * ok / n).toFixed(2)}% (≥ 90%)`);
    assert.equal(twin, nt, `GPU == CPU twin (${twin}/${nt})`);
    const [bx0, by0, bx1, by1] = fixture.ball.refBBox;
    for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) assert.equal(at(x, y), ref(x, y), `ball px ${x},${y}`);
    await page.close();
  } finally { await browser.close(); await srv.close(); }
});

test('GPU: airborne ball shadow separates by round(0.55·z·SX) px; top goal + flags draw', async (t) => {
  const browser = await launchChromium();
  if (!browser) { t.skip('Playwright/Chromium unavailable'); return; }
  const srv = await serve();
  try {
    const z = 1.5, bx = 30, by = 104;
    const { page, errors } = await openPage(browser, `${srv.url}/index.html?profile=legacy&scene=pitch&props=1&cam=73,341&ball=${bx},${by},${z}`);
    assert.deepEqual(errors, []);
    const cam = await page.evaluate(() => __SU.scene.view.camPx.slice());
    const img = await lowResIdx(page);
    const at = (x, y) => img[y * 320 + x];
    const gx = Math.round(SX * bx) - cam[0], gy = Math.round(SY * by) - cam[1];
    const lift = Math.round(SZ * z);
    assert.equal(at(gx, gy - 2 - lift), 4, 'ball top row lifted by round(SZ·z)');
    // the shadow pass projects the ROUNDED ground point, then rounds again (pixel-corner disc)
    const sx = Math.round(Math.round(SX * bx) + 0.55 * z * SX) - cam[0], sy = Math.round(Math.round(SY * by) + 0.21 * z * SY) - cam[1];
    let shadow = 0;
    for (let y = sy - 2; y <= sy + 1; y++) for (let x = sx - 2; x <= sx + 1; x++) if (at(x, y) === 7) shadow++;
    assert.equal(shadow, 12, `12-px ball shadow at +${sx - gx} px`);
    assert.equal(sx - gx, Math.round(0.55 * z * SX));
    await page.close();
    // top goal and the top-left flag
    const o = await openPage(browser, `${srv.url}/index.html?profile=legacy&scene=pitch&props=1&cam=-20,-30`);
    assert.deepEqual(o.errors, []);
    const c2 = await o.page.evaluate(() => __SU.scene.view.camPx.slice());
    const im2 = await lowResIdx(o.page);
    const at2 = (x, y) => im2[(y - c2[1]) * 320 + (x - c2[0])];
    const g0 = goalGeometry(0);
    assert.equal(at2(g0.P0 + 20, -18), 4, 'top crossbar white');
    assert.equal(at2(0, -5), 4, 'flag pole lit column');
    assert.equal(at2(2, -9), 9, 'pennant red');
    await o.page.close();
  } finally { await browser.close(); await srv.close(); }
});
