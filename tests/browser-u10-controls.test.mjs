// U10 controls in Chromium (D-U10-1/2): the charge bar fills in controls.barTime_s and is drawn white /
// yellow / red by zone; SPRINT from the keyboard (Left Shift), an emulated gamepad (RT, button 7) and the
// touch S button makes the controlled player faster, drains his sprint energy and draws the gauge.
// Screenshots (deviceScaleFactor 1) go to $SU_SHOTS (if set). Skips without Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { serve, launchChromium } from './helpers/browser.mjs';

const HOLD = `(() => { const q = []; window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; }; window.cancelAnimationFrame = () => {}; })();`;
const PAD = () => {
  const mk = (i) => ({ id: `U10 pad ${i}`, index: i, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) });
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
  await page.evaluate(() => { __SU.game.match().sim.ai = () => {}; });   // the CPU stands still: only our player moves
}
/** P1's player at `d` m from the goal he attacks (facing it), with the ball or not, sprint energy full. */
const place = (page, d, withBall = true) => page.evaluate(async ([d, withBall]) => {
  const P = await import('/src/game/pitch.js');
  const st = __SU.game.match().state, i = st.ctrlOf[0], p = st.players[i], b = st.ball;
  const gy = P.defendedEnd(0, st.half) === 0 ? P.LENGTH : 0, sgn = gy > P.LENGTH / 2 ? 1 : -1;
  for (let k = 12; k < 22; k++) { const q = st.players[k]; q.x = 2 + (k - 11); q.y = gy - sgn * (P.LENGTH - 4); q.vx = q.vy = 0; }
  p.x = P.CX; p.y = gy - sgn * d; p.vx = p.vy = 0; p.face = sgn > 0 ? Math.PI / 2 : -Math.PI / 2; p.act = 'idle'; p.actT = 0; p.spr = 1;
  if (withBall) { b.owner = i; b.flags = 0; b.x = p.x; b.y = p.y + sgn * 0.4; }
  else { b.owner = -1; b.flags = 0; b.x = 3; b.y = gy - sgn * 5; }
  b.z = 0; b.vx = b.vy = b.vz = 0; b.lastTouch = i; b.lastTeam = 0;
  st.aux.kickId = -1; st.aux.noOwnT = 0; st.aux.passTo = -1; st.aux.offRule = 0;
  return { i, sgn };
}, [d, withBall]).then(async (r) => { await step(page, 30); return r; });
const me = (page) => page.evaluate(() => { const st = __SU.game.match().state, p = st.players[st.ctrlOf[0]]; return { v: Math.hypot(p.vx, p.vy), spr: p.spr, ctl: { ...st.ctl[0] }, owner: st.ball.owner, i: st.ctrlOf[0], phase: st.phase }; });
/** Colours (rgb strings) of the HUD pixels that exist only because of `field` (ctl charge or spr < 1). */
const hudDiff = (page, what) => page.evaluate((what) => {
  const st = __SU.game.match().state, c = st.ctl[0], p = st.players[st.ctrlOf[0]], L = __SU.game.layer, pal = __SU.renderer.palette;
  __SU.scene.render(1, 0);
  const a = Array.from(L.px);
  const keep = [c.shootT, c.loftT, c.thruT, p.spr];
  if (what === 'bar') { c.shootT = -1; c.loftT = -1; c.thruT = -1; } else p.spr = 1;
  __SU.scene.render(1, 0);
  const b = L.px, cols = {};
  let n = 0;
  for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) { n++; const rgb = pal.colours[a[k] - 1]; if (rgb) cols[rgb.join(',')] = (cols[rgb.join(',')] || 0) + 1; }
  [c.shootT, c.loftT, c.thruT, p.spr] = keep;
  __SU.scene.render(1, 0);
  return { n, cols };
}, what);
const shot = async (page, name) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.locator('canvas').first().screenshot({ path: path.join(SHOTS, name) });
};
const WHITE = '240,240,240', RED_HINT = (k) => { const [r, g, b] = k.split(',').map(Number); return r > 180 && g < 100 && b < 100; };
const YELLOW_HINT = (k) => { const [r, g, b] = k.split(',').map(Number); return r > 200 && g > 180 && b < 80; };

/** Hold SHOOT through the three zones: each step the bar fill is white, yellow, red. */
async function barZones(page, press, release, prefix) {
  const T = await page.evaluate(() => { const C = __SU.T.gameplay.controls; return { bt: C.barTime_s, z: C.barZones }; });
  assert.ok(T.bt <= 0.6, `barTime_s ${T.bt}`);
  const { i } = await place(page, 60);
  await step(page, 1);
  await press();
  let held = 0;
  const seen = [];
  for (const [f, name, test] of [[T.z[0] * 0.6, 'white', (k) => k === WHITE], [(T.z[0] + T.z[1]) / 2, 'yellow', YELLOW_HINT], [(T.z[1] + 1) / 2, 'red', RED_HINT]]) {
    const ticks = Math.round(f * T.bt * 60);
    await step(page, ticks - held); held = ticks;
    const s = await me(page);
    assert.ok(s.ctl.shootT > 0 && s.owner === i, `${name}: charging (shootT ${s.ctl.shootT}, owner ${s.owner})`);
    const d = await hudDiff(page, 'bar');
    assert.ok(d.n > 40, `${name}: bar drawn (${d.n} px)`);
    const keys = Object.keys(d.cols);
    assert.ok(keys.some(test), `${name} fill at f ${f.toFixed(2)}: colours ${JSON.stringify(d.cols)}`);
    for (const other of [['white', (k) => false], ['yellow', YELLOW_HINT], ['red', RED_HINT]]) if (other[0] !== name && other[0] !== 'white') assert.ok(!keys.some(other[1]), `${name}: no ${other[0]} (${JSON.stringify(d.cols)})`);
    seen.push(name);
    await shot(page, `${prefix}-bar-${name}.png`);
  }
  await release(); await step(page, 6);
  const k = await me(page);
  assert.ok(k.owner !== i, 'kicked on the release');
  assert.deepEqual(seen, ['white', 'yellow', 'red']);
}

/** Run toward the attacked goal for 45 ticks, SPRINT held or not: top speed, energy, gauge pixels. */
async function sprintRun(page, setSprint, setStick, withBall, prefix) {
  const out = {};
  for (const spr of [false, true]) {
    const { sgn } = await place(page, 80, withBall);
    await setStick(sgn); await setSprint(spr);
    let v = 0;
    for (let k = 0; k < 9; k++) { await step(page, 5); v = Math.max(v, (await me(page)).v); }
    const s = await me(page);
    out[spr ? 'sprint' : 'run'] = { v, spr: s.spr, owner: s.owner, i: s.i };
    if (spr) {
      const g = await hudDiff(page, 'gauge');
      out.gauge = g.n;
      await shot(page, `${prefix}-sprint-gauge${withBall ? '-ball' : ''}.png`);
    }
    await setSprint(false); await setStick(0);
    await step(page, 2);
  }
  assert.ok(out.sprint.v > out.run.v * 1.1, `${prefix}: sprint ${out.sprint.v.toFixed(2)} vs run ${out.run.v.toFixed(2)} m/s`);
  assert.ok(out.sprint.spr < 0.95 && out.sprint.spr > 0, `${prefix}: energy used (${out.sprint.spr.toFixed(3)})`);
  assert.equal(out.run.spr, 1, `${prefix}: running uses no sprint energy`);
  if (withBall) assert.ok(out.gauge > 20, `${prefix}: sprint gauge drawn (${out.gauge} px)`);   // (without the ball the camera stays on the ball)
  if (withBall) assert.equal(out.sprint.owner, out.sprint.i, `${prefix}: keeps the ball while sprinting`);
  return out;
}

test('keyboard: Left Shift sprints (faster, energy, gauge); SHOOT bar white / yellow / red', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const ctx = await browser.newContext({ viewport: { width: 640, height: 512 }, deviceScaleFactor: 1 });
    const { page, errors } = await open(ctx, `${srv.url}/index.html?seed=7`);
    await startMatch(page);
    let key = null;
    const setStick = async (sgn) => { if (key) await page.keyboard.up(key); key = sgn > 0 ? 'ArrowDown' : sgn < 0 ? 'ArrowUp' : null; if (key) await page.keyboard.down(key); };
    const setSprint = async (on) => { if (on) await page.keyboard.down('ShiftLeft'); else await page.keyboard.up('ShiftLeft'); };
    const r = await sprintRun(page, setSprint, setStick, false, 'key');
    await sprintRun(page, setSprint, setStick, true, 'key');
    t.diagnostic(`keyboard: run ${r.run.v.toFixed(2)} m/s, sprint ${r.sprint.v.toFixed(2)} m/s, energy after 45 ticks ${r.sprint.spr.toFixed(3)}`);
    await barZones(page, () => page.keyboard.down('KeyX'), () => page.keyboard.up('KeyX'), 'key');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); }
});

test('gamepad: RT sprints; pad X bar white / yellow / red', async (t) => {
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
    const setStick = (sgn) => page.evaluate((s) => window.__padAxes(0, s), sgn);
    const setSprint = (on) => pad(7, on);
    const r = await sprintRun(page, setSprint, setStick, true, 'pad');
    t.diagnostic(`pad (with the ball): run ${r.run.v.toFixed(2)} m/s, sprint ${r.sprint.v.toFixed(2)} m/s`);
    // an analog trigger only half pressed (value 0.6, pressed false) still sprints
    {
      const { sgn } = await place(page, 80, false);
      await setStick(sgn);
      await page.evaluate(() => { const b = window.__PAD[0].buttons[7]; b.pressed = false; b.value = 0.6; window.__PAD[0].timestamp++; });
      await step(page, 30);
      assert.ok((await me(page)).spr < 1, 'RT at 60 % sprints');
      await pad(7, false); await setStick(0); await step(page, 2);
    }
    await barZones(page, () => pad(2, true), () => pad(2, false), 'pad');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); }
});

test('touch: the S button sprints', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    const { page, errors } = await open(ctx, `${srv.url}/index.html?seed=5`);
    await startMatch(page);
    const tp = (type, c, id) => page.evaluate(([type, x, y, id]) => window.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: id, clientX: x, clientY: y, isPrimary: true, bubbles: true })), [type, c.cx, c.cy, id]);
    const L = await page.evaluate(() => { const tc = __SU.game.input.touch; tc.relayout(); return { ...tc.layout }; });
    assert.ok(L.s && L.s.r > 10, 'S button in the layout');
    const { sgn } = await place(page, 80, false);
    // stick: a finger in the stick zone dragged toward the attacked goal
    const z = L.stickZone, sx = z.x + z.w / 2, sy = z.y + z.h / 2;
    await tp('pointerdown', { cx: sx, cy: sy }, 3);
    await tp('pointermove', { cx: sx, cy: sy + sgn * 50 }, 3);
    await tp('pointerdown', L.s, 4);
    await step(page, 40);
    const s = await me(page);
    assert.ok(s.spr < 0.95, `touch S sprints (energy ${s.spr.toFixed(3)})`);
    await shot(page, 'touch-sprint.png');
    await tp('pointerup', L.s, 4); await tp('pointerup', { cx: sx, cy: sy + sgn * 50 }, 3);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); }
});
