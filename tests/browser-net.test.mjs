// ?scene=match&net=loopback (B2/S8a-net-core): host + guest run in one page
// through the simulated link; the guest's view tracks the host and the page
// renders it without errors. Skips without Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launchChromium } from './helpers/browser.mjs';

test('match scene ?net=loopback runs host + guest through the loopback link', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 512 }, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${srv.url}/index.html?scene=match&net=loopback&seed=5&home=BRA&away=SCO&half=40&lat=60&jit=10&loss=0.05`);
    await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 20000 });
    assert.equal(await page.evaluate(() => __SU.error), null);
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
      const m = __SU.match, n = m.net;
      m.stepN(1800);
      const h = m.state, v = n.guest.view;
      let maxD = 0;
      for (let i = 0; i < 22; i++) maxD = Math.max(maxD, Math.hypot(h.players[i].x - v.players[i].x, h.players[i].y - v.players[i].y));
      return {
        started: n.guest.started, hostTick: h.tick, guestTick: n.guest.tick, snaps: n.guest.stats.snapshots,
        presses: n.guest.stats.presses, applied: n.host.stats.guestRises, rtt: n.guest.rtt, maxD,
        shownIsGuest: m.shown === v, phase: h.phase,
      };
    });
    t.diagnostic(JSON.stringify(r));
    assert.ok(r.started);
    assert.ok(r.snaps > 1500, `${r.snaps} snapshots`);
    assert.ok(r.guestTick > r.hostTick && r.guestTick - r.hostTick < 15, `guest leads the host (${r.guestTick} vs ${r.hostTick})`);
    assert.ok(r.rtt > 100 && r.rtt < 180, `rtt ${r.rtt}`);
    assert.ok(r.shownIsGuest);
    assert.ok(r.maxD < 12, `guest view tracks the host (max player gap ${r.maxD.toFixed(2)} m)`);
    // live keyboard input on the guest (arrows) while the real loop runs
    await page.keyboard.down('ArrowLeft');
    await page.waitForTimeout(400);
    await page.keyboard.up('ArrowLeft');
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => __SU.error), null);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await srv.close?.();
  }
});
