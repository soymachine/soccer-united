// U9 controls in Chromium (D-U9-1/2): keyboard SHOOT / B / Y holds charge a bar drawn by the HUD
// and kick on release; an emulated gamepad (navigator.getGamepads stub) A = instant pass, B = lofted,
// Y = through, LB = switch; the NEXT marker is drawn without the ball; touch play has the X (SHOOT)
// and Y (THROUGH) buttons and they drive the sim. Screenshots (deviceScaleFactor 1) go to
// $SU_SHOTS (if set). Skips without Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { serve, launchChromium } from './helpers/browser.mjs';

const HOLD = `(() => { const q = []; window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; }; window.cancelAnimationFrame = () => {}; })();`;
const PAD = () => {
  const mk = (i) => ({ id: `U9 pad ${i}`, index: i, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) });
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
}
/** In the page: P1's player gets the ball `d` m from the goal he attacks, facing it; opponents moved away. */
const giveBall = (page, d) => page.evaluate(async (d) => {
  const P = await import('/src/game/pitch.js');
  const st = __SU.game.match().state, i = st.ctrlOf[0], p = st.players[i], b = st.ball;
  const gy = P.defendedEnd(0, st.half) === 0 ? P.LENGTH : 0, sgn = gy > P.LENGTH / 2 ? 1 : -1;
  for (let k = 12; k < 22; k++) { const q = st.players[k]; q.x = 2 + (k - 11); q.y = gy - sgn * (P.LENGTH - 4); q.vx = q.vy = 0; }
  p.x = P.CX; p.y = gy - sgn * d; p.vx = p.vy = 0; p.face = sgn > 0 ? Math.PI / 2 : -Math.PI / 2; p.act = 'idle'; p.actT = 0;
  b.owner = i; b.flags = 0; b.x = p.x; b.y = p.y + sgn * 0.4; b.z = 0; b.vx = b.vy = b.vz = 0; b.lastTouch = i; b.lastTeam = 0;
  st.aux.kickId = -1; st.aux.noOwnT = 0; st.aux.passTo = -1;
  st.aux.offRule = 0;   // the parked defenders would leave every mate offside
  return { i, sgn };
}, d).then(async (r) => { await step(page, 40); return r; });   // the camera catches up (the bar is drawn on screen only)
/** HUD layer pixels that the charge bar adds (render with and without the charge, same state). */
const barPixels = (page) => page.evaluate(() => {
  const st = __SU.game.match().state, c = st.ctl[0], L = __SU.game.layer;
  __SU.scene.render(1, 0);
  const a = Array.from(L.px);
  const keep = [c.shootT, c.loftT, c.thruT];
  c.shootT = -1; c.loftT = -1; c.thruT = -1;
  __SU.scene.render(1, 0);
  const b = L.px;
  let n = 0;
  for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) n++;
  [c.shootT, c.loftT, c.thruT] = keep;
  __SU.scene.render(1, 0);
  return n;
});
const shot = async (page, name) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.locator('canvas').first().screenshot({ path: path.join(SHOTS, name) });
};
const ball = (page) => page.evaluate(() => { const st = __SU.game.match().state, b = st.ball; return { phase: st.phase, act: st.players[st.ctrlOf[0]].act, owner: b.owner, v: Math.hypot(b.vx, b.vy), z: b.z, vz: b.vz, ctl: { ...st.ctl[0] }, ctrl: st.ctrlOf[0], passTo: st.aux.passTo, next: __SU.game.match().sim?.swNext?.[0] ?? null }; });

test('keyboard: SHOOT / B / Y holds draw the charge bar and kick on release', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const ctx = await browser.newContext({ viewport: { width: 640, height: 512 }, deviceScaleFactor: 1 });
    const { page, errors } = await open(ctx, `${srv.url}/index.html?seed=7`);
    await startMatch(page);
    // SHOOT (X): a short hold → low bar; a long hold → high bar; release → a shot
    for (const [ticks, name] of [[8, 'shot-bar-low.png'], [30, 'shot-bar-high.png']]) {   // U10: 30 (was 50): the bar fills in 0.55 s and auto-kicks at 0.8 s
      const { i } = await giveBall(page, 22);
      await step(page, 1);
      await page.keyboard.down('KeyX'); await step(page, ticks);
      const s = await ball(page);
      assert.ok(s.ctl.shootT > 0 && s.owner === i, `charging (shootT ${s.ctl.shootT})`);
      const px = await barPixels(page);
      assert.ok(px > 40, `the bar is drawn (${px} px)`);
      await shot(page, name);
      await page.keyboard.up('KeyX'); await step(page, 6);
      const k = await ball(page);
      assert.ok(k.owner !== i && k.v > 15, `kicked (owner ${k.owner}, ${k.v.toFixed(1)} m/s)`);
    }
    // B (Z): lofted pass
    {
      const { i } = await giveBall(page, 60);
      await step(page, 1);
      await page.keyboard.down('KeyZ'); await step(page, 20);
      assert.ok((await ball(page)).ctl.loftT > 0, 'B charges');
      assert.ok(await barPixels(page) > 40, 'B bar drawn');
      await shot(page, 'loft-bar.png');
      await page.keyboard.up('KeyZ'); await step(page, 10);
      const k = await ball(page);
      assert.ok(k.owner !== i && k.z > 0.5, `lofted (z ${k.z.toFixed(2)})`);
    }
    // Y (C): through pass along the ground
    {
      const { i } = await giveBall(page, 60);
      await step(page, 1);
      await page.keyboard.down('KeyC'); await step(page, 15);
      const y = await ball(page);
      assert.ok(y.ctl.thruT > 0, `Y charges (phase ${y.phase})`);
      await page.keyboard.up('KeyC'); await step(page, 4);
      const k = await ball(page);
      assert.ok(k.owner !== i && k.v > 8 && k.z < 0.5, `through ball (v ${k.v.toFixed(1)}, z ${k.z.toFixed(2)})`);
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); }
});

test('gamepad: A instant pass, B lofted, Y through; NEXT marker without the ball; LB switches', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const ctx = await browser.newContext({ viewport: { width: 640, height: 512 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(PAD);
    const { page, errors } = await open(ctx, `${srv.url}/index.html?seed=9`);
    await page.evaluate(() => { const e = new Event('gamepadconnected'); e.gamepad = window.__PAD[0]; window.dispatchEvent(e); });
    await startMatch(page);
    const pad = (k, on) => page.evaluate(([k, on]) => window.__padSet(k, on), [k, on]);
    // A: pass on the press, no bar
    {
      const { i, sgn } = await giveBall(page, 60);
      await page.evaluate((s) => window.__padAxes(0, s), sgn);
      await step(page, 1);
      await pad(0, true); await step(page, 3);
      const k = await ball(page);
      assert.ok(k.owner !== i && k.v > 6, `A passes at once (owner ${k.owner}, v ${k.v.toFixed(1)})`);
      assert.equal(k.ctl.shootT, -1);
      await pad(0, false); await page.evaluate(() => window.__padAxes(0, 0)); await step(page, 2);
    }
    for (const [btn, key, check] of [[1, 'loftT', (k) => k.z > 0.5], [3, 'thruT', (k) => k.z < 0.5 && k.v > 8]]) {
      const { i } = await giveBall(page, 60);
      await step(page, 1);
      await pad(btn, true); await step(page, 20);
      assert.ok((await ball(page)).ctl[key] > 0, `pad ${btn} charges ${key}`);
      assert.ok(await barPixels(page) > 40);
      await pad(btn, false); await step(page, 8);
      const k = await ball(page);
      assert.ok(k.owner !== i && check(k), `pad ${btn} kicks (v ${k.v.toFixed(1)} z ${k.z.toFixed(2)})`);
    }
    // without the ball: the opponents have it → NEXT marker; LB switches to that mate
    await step(page, 1);
    const ns = await page.evaluate(() => {
      const st = __SU.game.match().state, b = st.ball, j = 20, q = st.players[j], me = st.players[st.ctrlOf[0]];
      q.x = me.x + 6; q.y = me.y; q.vx = q.vy = 0;   // the carrier next to us: the mates around are on screen
      b.owner = j; b.x = q.x; b.y = q.y; b.z = 0; b.vx = b.vy = b.vz = 0; b.lastTouch = j; b.lastTeam = 1; st.aux.passTo = -1;
      st.ctl[0].switchT = 5;
      return st.ctrlOf[0];
    });
    await step(page, 2);
    // U15: the faster through ball above can leave the kicker in control, still in his kick act (no switch then)
    for (let k = 0; k < 60 && await page.evaluate(() => { const st = __SU.game.match().state; return st.players[st.ctrlOf[0]].act === 'kick'; }); k++) await step(page, 1);
    while (await page.evaluate(() => __SU.game.match().state.tick % 40 >= 24)) await step(page, 1);   // NEXT blinks 30 on / 10 off
    const before = await ball(page);
    assert.ok(before.next >= 0 && before.next !== ns, `NEXT marker target ${before.next}`);
    await shot(page, 'switch-next-marker.png');
    await pad(4, true); await step(page, 2); await pad(4, false); await step(page, 1);
    const after = await ball(page);
    assert.equal(after.ctrl, before.next, `LB switched to the NEXT mate (${ns} / ${before.ctrl} → ${after.ctrl}, next ${before.next})`);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); }
});

test('touch: the X (SHOOT) and Y (THROUGH) buttons exist in play and drive the sim', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    const { page, errors } = await open(ctx, `${srv.url}/index.html?seed=5`);
    await startMatch(page);
    const tp = (type, c, id) => page.evaluate(([type, x, y, id]) => window.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: id, clientX: x, clientY: y, isPrimary: true, bubbles: true })), [type, c.cx, c.cy, id]);
    // the touch layout (CSS px) of play mode; the first touch on a button activates touch play
    const L = await page.evaluate(() => { const tc = __SU.game.input.touch; tc.relayout(); return { ...tc.layout, tcMode: tc.mode }; });
    assert.equal(L.tcMode, 'play');
    assert.ok(L.x && L.y && L.x.r > 10 && L.y.r > 10, `X / Y buttons in the layout (${Object.keys(L)})`);
    const { i } = await giveBall(page, 22);
    await step(page, 1);
    await tp('pointerdown', L.x, 7);
    await step(page, 20);
    const xs = await ball(page);
    assert.ok(xs.ctl.shootT > 0, `touch X charges the shot (${xs.ctl.shootT})`);
    await shot(page, 'touch-shot-bar.png');
    await tp('pointerup', L.x, 7); await step(page, 6);
    let k = await ball(page);
    assert.ok(k.owner !== i && k.v > 15, `touch shot (v ${k.v.toFixed(1)})`);
    const g = await giveBall(page, 60);
    await step(page, 1);
    await tp('pointerdown', L.y, 8); await step(page, 15);
    assert.ok((await ball(page)).ctl.thruT > 0, 'touch Y charges the through ball');
    await tp('pointerup', L.y, 8); await step(page, 4);
    k = await ball(page);
    assert.ok(k.owner !== g.i, 'touch through pass played');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); }
});
