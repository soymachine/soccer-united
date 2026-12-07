// Boot smoke test: index.html boots in headless Chromium (WebGL2), loads the
// data, and presents a blank 320×256 frame at an integer scale, centred and
// letterboxed, with crisp (single-colour) edges. Skips without Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launchChromium } from './helpers/browser.mjs';

const SIZES = [[320, 256], [800, 600], [1280, 720], [1920, 1080], [500, 1000]];

test('boots to a blank integer-scaled, letterboxed 320x256 frame', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  const errors = [];
  try {
    for (const [w, h] of SIZES) {
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      await page.goto(`${srv.url}/index.html?scene=blank&seed=42&debug=0`);
      await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 15000 });
      const su = await page.evaluate(() => ({ ready: __SU.ready, error: __SU.error, layout: { ...__SU.layout }, seed: __SU.params.seed, tick: __SU.loop?.tick }));
      assert.equal(su.error, null); assert.equal(su.ready, true); assert.equal(su.seed, 42);
      const L = su.layout;
      const s = Math.max(1, Math.floor(Math.min(w / 320, h / 256)));
      assert.equal(L.scale, s, `${w}x${h} scale`);
      assert.deepEqual([L.w, L.h, L.x, L.y], [320 * s, 256 * s, Math.floor((w - 320 * s) / 2), Math.floor((h - 256 * s) / 2)]);
      await page.waitForTimeout(150);
      // Read back the presented pixels via a screenshot and check frame vs letterbox exactly.
      const shot = await page.screenshot();
      const { frameOk, boxOk } = await checkShot(page, shot, L);
      assert.ok(frameOk, `${w}x${h}: frame interior is the blank colour`);
      assert.ok(boxOk, `${w}x${h}: letterbox is black and edges are crisp`);
      // Optional: keep the captures for review (SU_SHOT_DIR=/some/dir node --test ...).
      if (process.env.SU_SHOT_DIR) await page.screenshot({ path: `${process.env.SU_SHOT_DIR}/boot_${w}x${h}.png` });
      await page.close();
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await srv.close();
  }
});

/** Decode the PNG in the page and test pixels just inside/outside the frame rect. */
async function checkShot(page, png, L) {
  return page.evaluate(async ({ b64, L }) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const cv = new OffscreenCanvas(img.width, img.height); const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    const at = (x, y) => { const i = (y * img.width + x) * 4; return [d[i], d[i + 1], d[i + 2]]; };
    const eq = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
    const grass = [112, 144, 0], black = [0, 0, 0];
    const x0 = L.x, y0 = L.y, x1 = L.x + L.w - 1, y1 = L.y + L.h - 1;
    const inside = [[x0, y0], [x1, y0], [x0, y1], [x1, y1], [(x0 + x1) >> 1, (y0 + y1) >> 1]];
    const outside = [[x0 - 1, y0], [x1 + 1, y1], [x0, y0 - 1], [x1, y1 + 1]].filter(([x, y]) => x >= 0 && y >= 0 && x < img.width && y < img.height);
    return { frameOk: inside.every(([x, y]) => eq(at(x, y), grass)), boxOk: outside.every(([x, y]) => eq(at(x, y), black)) };
  }, { b64: png.toString('base64'), L });
}
