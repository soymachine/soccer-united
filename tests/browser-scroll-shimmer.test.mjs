// Style-critic regression (B1): no shimmer when the camera scrolls 1 px at a
// time (SYNTHESIS §2.8 integer snapping). For consecutive camera positions the
// overlap of frame k+1 must equal frame k shifted by exactly the camera delta,
// and sub-pixel camera moves may only change the frame when the rounded camera
// changes. Full sweep: tools/qa/style-check.mjs. Skips without Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launchChromium } from './helpers/browser.mjs';

const W = 320, H = 256;

test('pitch scroll: 1-px camera steps are rigid shifts (no shimmer)', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 512 } });
    await page.goto(`${srv.url}/index.html?scene=pitch&cam=73,267`);
    await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 15000 });
    const res = await page.evaluate(({ W, H }) => {
      const S = window.__SU;
      const at = (x, y) => { S.scene.setCam(x, y); S.scene.render(1, 0); return S.renderer.readLowRes().slice(); };
      const shiftBad = (a, b, dx, dy) => {   // b(x,y) vs a(x+dx, y+dy) over the overlap
        let bad = 0;
        for (let y = Math.max(0, -dy); y < Math.min(H, H - dy); y++) for (let x = Math.max(0, -dx); x < Math.min(W, W - dx); x++) {
          const i = (y * W + x) * 4, j = ((y + dy) * W + x + dx) * 4;
          if (a[j] !== b[i] || a[j + 1] !== b[i + 1] || a[j + 2] !== b[i + 2]) bad++;
        }
        return bad;
      };
      const out = {};
      for (const [name, dx, dy] of [['+x', 1, 0], ['-x', -1, 0], ['+y', 0, 1], ['-y', 0, -1], ['diag', 1, 1]]) {
        let prev = at(73, 267), bad = 0;
        for (let k = 1; k <= 16; k++) { const cur = at(73 + k * dx, 267 + k * dy); bad += shiftBad(prev, cur, dx, dy); prev = cur; }
        out[name] = bad;
      }
      // Sub-pixel sweep in 0.25 px steps.
      let prev = at(73, 267), pr = 73, spurious = 0, badShift = 0;
      for (let k = 1; k <= 16; k++) {
        const x = 73 + k * 0.25, r = Math.round(x), cur = at(x, 267);
        if (r === pr) { for (let i = 0; i < cur.length; i++) if (cur[i] !== prev[i]) { spurious++; break; } }
        else badShift += shiftBad(prev, cur, r - pr, 0);
        prev = cur; pr = r;
      }
      out.subSpurious = spurious; out.subBadShift = badShift;
      return out;
    }, { W, H });
    t.diagnostic(JSON.stringify(res));
    for (const [k, v] of Object.entries(res)) assert.equal(v, 0, `${k}: pixels changed beyond the expected shift`);
    await page.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});
