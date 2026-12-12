// U11 keeper control in Chromium (D-U11-3): the KEEPER key (P1 V), an emulated gamepad's LT + RT
// together and the touch G button select P1's goalkeeper (the marker moves to him); A / Space = LOW
// dive (ctl.gkH 1), B / Z = MID dive (gkH 2); KEEPER again (or pad Y) gives the outfield back.
// Screenshots (deviceScaleFactor 1) go to $SU_SHOTS (if set). Skips without Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { serve, launchChromium } from './helpers/browser.mjs';

const HOLD = `(() => { const q = []; window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; }; window.cancelAnimationFrame = () => {}; })();`;
const PAD = () => {
  const mk = (i) => ({ id: `U11 pad ${i}`, index: i, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) });
  const pads = [mk(0), null, null, null];
  window.__PAD = pads;
  navigator.getGamepads = () => pads;
  window.__padSet = (k, on) => { pads[0].buttons[k].pressed = on; pads[0].buttons[k].value = on ? 1 : 0; pads[0].timestamp++; };
  window.__padAxes = (x, y) => { pads[0].axes[0] = x; pads[0].axes[1] = y; pads[0].timestamp++; };
};
const SHOTS = process.env.SU_SHOTS || '';

async function open(ctx, url) {
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(HOLD);
  await page.goto(url);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  return { page, errors };
}
const step = (page, n) => page.evaluate((n) => { __SU.loop.stepN(n); __SU.scene.render(1, 0); return __SU.game.flow(); }, n);
async function startMatch(page) {
  await step(page, 5);
  await page.evaluate(() => __SU.game.startMatch({}));
  await page.waitForFunction(() => __SU.game.flow().startsWith('match'), null, { timeout: 15000, polling: 50 });
  for (let i = 0; i < 60; i++) {
    if (await page.evaluate(() => __SU.game.match().state.phase === 'play')) break;
    await step(page, 30);
  }
  assert.equal(await page.evaluate(() => __SU.game.match().state.phase), 'play');
  await page.evaluate(() => { __SU.game.match().sim.ai = () => {}; });   // the CPU stands still
}
/** The ball loose 15 m in front of P1's goal (nobody near), P1 on an outfield player. */
const setup = (page) => page.evaluate(async () => {
  const P = await import('/src/game/pitch.js');
  const st = __SU.game.match().state, b = st.ball;
  const gy = P.defendedEnd(0, st.half) === 0 ? 0 : P.LENGTH, sgn = gy === 0 ? 1 : -1;
  for (let k = 1; k < 22; k++) { if (k === 11) continue; const q = st.players[k]; q.x = 4 + (k % 11) * 4; q.y = gy + sgn * (45 + (k > 11 ? 8 : 0)); q.vx = q.vy = 0; }
  const g = st.players[0]; g.x = P.CX; g.y = gy + sgn * 3; g.vx = g.vy = 0; g.act = 'idle';
  b.owner = -1; b.flags = 0; b.x = P.CX + 9; b.y = gy + sgn * 15; b.z = 0; b.vx = b.vy = b.vz = 0;
  st.aux.kickId = -1; st.aux.noOwnT = 0; st.aux.passTo = -1;
  if (st.ctrlOf[0] === 0) { st.players[0].ctrl = -1; st.players[9].ctrl = 0; st.ctrlOf[0] = 9; st.ctl[0].gk = 0; }
  return sgn;
}).then(async (r) => { await step(page, 2); return r; });
const me = (page) => page.evaluate(() => { const st = __SU.game.match().state, g = st.players[0]; return { i: st.ctrlOf[0], gk: st.ctl[0].gk, gkH: st.ctl[0].gkH, act: g.act, x: g.x, y: g.y }; });
const shot = async (page, name) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.locator('canvas').first().screenshot({ path: path.join(SHOTS, name) });
};

test('keyboard: V takes the keeper, arrows move him, Space = low dive, Z = mid dive, V again = back', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const ctx = await browser.newContext({ viewport: { width: 640, height: 512 }, deviceScaleFactor: 1 });
    const { page, errors } = await open(ctx, `${srv.url}/index.html?seed=7`);
    await startMatch(page);
    await setup(page);
    assert.notEqual((await me(page)).i, 0);
    await page.keyboard.down('KeyV'); await step(page, 2); await page.keyboard.up('KeyV'); await step(page, 2);
    let s = await me(page);
    assert.equal(s.i, 0, 'V: P1 controls the keeper'); assert.equal(s.gk, 1);
    await shot(page, 'kb-keeper-selected.png');
    const x0 = s.x;
    await page.keyboard.down('ArrowRight'); await step(page, 30); await page.keyboard.up('ArrowRight'); await step(page, 10);
    s = await me(page);
    assert.ok(s.x > x0 + 1.5, `moved ${x0.toFixed(2)} → ${s.x.toFixed(2)}`);
    await page.keyboard.down('ArrowLeft'); await page.keyboard.down('Space'); await step(page, 2);
    s = await me(page);
    assert.equal(s.act, 'dive', 'Space: dive'); assert.equal(s.gkH, 1, 'low');
    await shot(page, 'kb-keeper-low-dive.png');
    await page.keyboard.up('Space'); await page.keyboard.up('ArrowLeft');
    await step(page, 90);
    await page.keyboard.down('KeyZ'); await step(page, 2);
    s = await me(page);
    assert.equal(s.act, 'dive', 'Z: dive'); assert.equal(s.gkH, 2, 'mid');
    await shot(page, 'kb-keeper-mid-dive.png');
    await page.keyboard.up('KeyZ'); await step(page, 90);
    await page.keyboard.down('KeyV'); await step(page, 2); await page.keyboard.up('KeyV'); await step(page, 2);
    s = await me(page);
    assert.notEqual(s.i, 0, 'V again: back to the outfield'); assert.equal(s.gk, 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); }
});

test('gamepad: LT + RT together take the keeper, A low dive, B mid dive, Y back', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const ctx = await browser.newContext({ viewport: { width: 640, height: 512 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(PAD);
    const { page, errors } = await open(ctx, `${srv.url}/index.html?seed=9`);
    await page.evaluate(() => { const e = new Event('gamepadconnected'); e.gamepad = window.__PAD[0]; window.dispatchEvent(e); });
    await startMatch(page);
    await setup(page);
    const pad = (k, on) => page.evaluate(([k, on]) => window.__padSet(k, on), [k, on]);
    // RT alone = sprint, not the keeper
    await pad(7, true); await step(page, 4);
    assert.notEqual((await me(page)).i, 0, 'RT alone does not take the keeper');
    await pad(6, true); await step(page, 2);
    let s = await me(page);
    assert.equal(s.i, 0, 'LT + RT: the keeper'); assert.equal(s.gk, 1);
    await pad(6, false); await pad(7, false); await step(page, 2);
    await shot(page, 'pad-keeper-selected.png');
    await pad(0, true); await step(page, 2);
    s = await me(page);
    assert.equal(s.act, 'dive'); assert.equal(s.gkH, 1, 'A: low dive');
    await pad(0, false); await step(page, 90);
    await pad(1, true); await step(page, 2);
    s = await me(page);
    assert.equal(s.act, 'dive'); assert.equal(s.gkH, 2, 'B: mid dive');
    await pad(1, false); await step(page, 90);
    await pad(3, true); await step(page, 2); await pad(3, false); await step(page, 2);
    s = await me(page);
    assert.notEqual(s.i, 0, 'Y: back to the outfield'); assert.equal(s.gk, 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); }
});

test('touch: the G button takes the keeper', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    const { page, errors } = await open(ctx, `${srv.url}/index.html?seed=5`);
    await startMatch(page);
    await setup(page);
    const tp = (type, c, id) => page.evaluate(([type, x, y, id]) => window.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: id, clientX: x, clientY: y, isPrimary: true, bubbles: true })), [type, c.cx, c.cy, id]);
    const L = await page.evaluate(() => { const tc = __SU.game.input.touch; tc.relayout(); return { ...tc.layout }; });
    assert.ok(L.k && L.k.r > 8, 'G button in the layout');
    await tp('pointerdown', L.k, 5); await step(page, 2); await tp('pointerup', L.k, 5); await step(page, 2);
    const s = await me(page);
    assert.equal(s.i, 0, 'G: the keeper'); assert.equal(s.gk, 1);
    await shot(page, 'touch-keeper-selected.png');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); }
});
