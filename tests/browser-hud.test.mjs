// Browser tests for the S7 HUD pass and the front-end flow (headless Chromium;
// skipped without Playwright):
//  1. the GL hud pass composites the HUD layer pixel-exactly: over the ref
//     fixture, every HUD pixel equals ref/locked/hud_mock.png and every other
//     pixel is untouched; the frame uses only base + U1/U2 colours (hud.md §5.1);
//  2. dim is the exact remap floor(c/2/16)·16 of the undimmed frame;
//  3. the default page boots to the title screen and a full friendly match
//     can be played start to finish by keyboard (title → play → teams →
//     match → pause/resume → half time → full time → main menu), no errors.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { serve, launchChromium } from './helpers/browser.mjs';
import { decodePNG } from '../tools/qa/lib/png.mjs';

const HOLD = `(() => { const q = []; window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; }; window.cancelAnimationFrame = () => {}; })();`;
const mock = decodePNG(fs.readFileSync(new URL('../ref/locked/hud_mock.png', import.meta.url)));
const render = JSON.parse(fs.readFileSync(new URL('../data/tuning/render.json', import.meta.url)));

async function open(browser, url, { hold = true, viewport = { width: 640, height: 512 } } = {}) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  if (hold) await page.addInitScript(HOLD);
  await page.goto(url);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  return { page, errors };
}
const lowRes = (page) => page.evaluate(() => { __SU.scene.render(1, 0); return Array.from(__SU.renderer.readLowRes()); });

test('GPU hud pass: HUD over the ref fixture == hud_mock.png on HUD pixels, rest untouched; dim remap exact', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const { page, errors } = await open(browser, `${srv.url}/index.html?scene=ref&seed=1`);
    const base = await lowRes(page);
    const res = await page.evaluate(async () => {
      const F = await import('/src/engine/render/font.js');
      const H = await import('/src/game/hud.js');
      const teams = __SU.teams.teams;
      const cro = teams.find((x) => x.code === 'CRO');
      const white = { ...cro, kits: { home: { q12: { shirt: '#F0F0F0' } } } };
      const hud = H.createHud({ T: __SU.T, setup: { teams: [white, teams[0]], kits: ['home', 'home'] }, palette: __SU.renderer.palette });
      const L = F.createLayer();
      hud.holderAt(L, '9 VIDOVIC', 0); hud.clockAt(L, "37'");
      hud.markerAt(L, 0, 177, 94); hud.markerAt(L, 1, 211, 69); hud.arrowAt(L, 1, 400, 119);
      __SU.scene.view.hudLayer = L;
      __SU.scene.render(1, 0);
      const hudImg = Array.from(__SU.renderer.readLowRes());
      L.clear(); L.dim = true;
      __SU.scene.render(1, 0);
      const dimImg = Array.from(__SU.renderer.readLowRes());
      __SU.scene.view.hudLayer = null;
      return { mask: Array.from(L.px), hudImg, dimImg, hudMask: (() => { const M = F.createLayer(); hud.holderAt(M, '9 VIDOVIC', 0); hud.clockAt(M, "37'"); hud.markerAt(M, 0, 177, 94); hud.markerAt(M, 1, 211, 69); hud.arrowAt(M, 1, 400, 119); return Array.from(M.px); })() };
    });
    let hudPx = 0, hudBad = 0, restBad = 0;
    const allowed = new Set([...render.palette.base, [240, 224, 64], [64, 192, 240]].map((c) => c.join(',')));
    let offPalette = 0;
    for (let i = 0; i < 320 * 256; i++) {
      const o = i * 4, rgb = [res.hudImg[o], res.hudImg[o + 1], res.hudImg[o + 2]];
      if (res.hudMask[i]) {
        hudPx++;
        if (rgb[0] !== mock.rgba[o] || rgb[1] !== mock.rgba[o + 1] || rgb[2] !== mock.rgba[o + 2]) hudBad++;
      } else if (rgb[0] !== base[o] || rgb[1] !== base[o + 1] || rgb[2] !== base[o + 2]) restBad++;
      if (!allowed.has(rgb.join(','))) offPalette++;
      // dim: floor(c / 2 / 16) · 16 per channel of the undimmed frame
      for (let c = 0; c < 3; c++) if (res.dimImg[o + c] !== Math.floor(base[o + c] / 32) * 16) { restBad += 1000000; break; }
    }
    assert.ok(hudPx > 150, `hud px ${hudPx}`);
    assert.equal(hudBad, 0, `${hudBad} HUD px differ from hud_mock.png`);
    assert.equal(restBad, 0, `non-HUD px changed or dim remap wrong (${restBad})`);
    assert.equal(offPalette, 0, `${offPalette} px outside base + U1/U2`);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); }
});

test('default page boots to the title; a full friendly match is playable by keyboard to full time', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const { page, errors } = await open(browser, `${srv.url}/index.html?seed=7`);
    const step = (n) => page.evaluate((n) => { __SU.loop.stepN(n); __SU.scene.render(1, 0); return __SU.game.flow(); }, n);
    const key = async (k, n = 2) => { await page.keyboard.press(k); return step(n); };
    assert.equal(await step(5), 'menu:title');
    assert.equal(await key('Enter'), 'menu:play');
    assert.equal(await key('Enter'), 'menu:teams');
    await key('ArrowRight');                       // P1 team
    await key('Space', 60);                        // lock P1; CPU picks (0.6 s)
    await key('Space', 2);                         // confirm the CPU team → kick-off
    await page.waitForFunction(() => __SU.game.flow() !== 'menu:teams', null, { timeout: 15000, polling: 50 });
    // U5: the SQUAD / TACTIC screen comes first; P (START) = PLAY
    assert.equal(await step(1), 'menu:squad');
    await key('KeyP', 2);
    await page.waitForFunction(() => __SU.game.flow() !== 'menu:squad', null, { timeout: 15000, polling: 50 });
    assert.equal(await step(1), 'match:play');
    await page.evaluate(() => { __SU.game.match().state.aux.halfLen = 4; });
    // play: hold right + fire a little (the human controls the team)
    await page.keyboard.down('ArrowUp'); await step(60); await page.keyboard.up('ArrowUp');
    assert.equal(await key('Escape'), 'match:pause');
    const tickPaused = await page.evaluate(() => __SU.game.match().state.tick);
    await step(30);
    assert.equal(await page.evaluate(() => __SU.game.match().state.tick), tickPaused, 'paused match is frozen');
    assert.equal(await key('Enter'), 'match:play');
    let flow = await step(600);
    // U57: the run-on after the ball goes out and the free-kick set-up wait (clock stopped) can push half time past 600 ticks
    for (let i = 0; i < 10 && flow !== 'match:half'; i++) flow = await step(120);
    assert.equal(flow, 'match:half');
    flow = await key('Enter');
    assert.equal(flow, 'match:play');
    for (let i = 0; i < 10 && flow !== 'match:full'; i++) flow = await step(120);
    assert.equal(flow, 'match:full');
    const st = await page.evaluate(() => { const m = __SU.game.match().state; return { phase: m.phase, half: m.half }; });
    assert.deepEqual(st, { phase: 'end', half: 2 });
    // full-time menu: MAIN MENU is the 3rd item
    await key('ArrowDown'); await key('ArrowDown');
    flow = await key('Enter', 2);
    await page.waitForFunction(() => __SU.game.flow() === 'menu:title', null, { timeout: 15000, polling: 50 });
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); }
});
