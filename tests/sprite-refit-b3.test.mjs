// B3/sprite-refit — guards for the character row-budget refit:
//  - figurePivotPx (projection.js): the depth-squash pivot between the ankles;
//  - ?scene=chars (headless Chromium, skips without Playwright): every idle and
//    run key in all 8 facings is 12–13 rows (class 1; open: run N keys 3/7 are
//    14) and the upright head is the ref's 4-row disc (headSnap).
// (The ref-scene sprite numbers are guarded by tests/qa-tools + the scorer.)
import './helpers/legacy-profile.mjs';   // U1: locked legacy scale profile
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { serve, launchChromium, ROOT } from './helpers/browser.mjs';
import { figurePivotPx, SY } from '../src/engine/render/projection.js';

const ANIM = JSON.parse(fs.readFileSync(`${ROOT}/data/tuning/anim.json`, 'utf8'));
const SHAPE = JSON.parse(fs.readFileSync(`${ROOT}/data/tuning/render.json`, 'utf8')).characters.shape;

test('figurePivotPx: off at zRange 0, mean of planted feet, lower foot dominates', () => {
  assert.equal(figurePivotPx(0.2, 0, -0.2, 0, 0.5, 0), 0);
  assert.ok(Math.abs(figurePivotPx(0.3, 0.02, 0.1, 0.02, 0.5, 0.3) - 0.5 * SY * 0.2) < 1e-9);
  // right foot lifted past the range: the pivot is the left (planted) foot
  assert.ok(Math.abs(figurePivotPx(0.3, 0.0, -0.2, 0.4, 0.5, 0.3) - 0.5 * SY * 0.3) < 1e-9);
  // scale 1 (no squash) never moves the figure
  assert.equal(figurePivotPx(0.3, 0.0, -0.2, 0.1, 1, 0.3), 0);
});

test('tuning: depth pivot and row-budget shape knobs are set', () => {
  assert.ok(ANIM.rig.figureDepthPivot_m > 0);
  assert.equal(SHAPE.headSnap, 1);
  assert.ok(SHAPE.bootH > 0 && SHAPE.bootH < 2);
});

async function open(browser, url) {
  const page = await browser.newPage({ viewport: { width: 640, height: 512 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 20000 });
  return { page, errors };
}

test('row budget in the browser (chars scene facings, head shape, boots)', async (t) => {
  const browser = await launchChromium();
  if (!browser) { t.skip('Playwright/Chromium unavailable'); return; }
  const srv = await serve();
  try {
    const { page, errors } = await open(browser, `${srv.url}/index.html?model=v1&profile=legacy&scene=chars&spin=0`);
    const r = await page.evaluate(() => {
      const S = window.__SU, sc = S.scene, pass = S.renderer.getPass('characters'), D = Math.PI / 180;
      const hs = [], heads = [];
      for (const clip of ['idle', 'run']) for (let k = 0; k < (clip === 'idle' ? 1 : 8); k++) for (let s = 0; s < 8; s++) {
        const f = sc.figure({ face: s * 45 * D, continuous: false, clip, key: k, heightClass: 1 });
        hs.push({ clip, k, s, h: f.h });
        // primitive ids (debugPrim: objId = 200 + primitive, 0 = head sphere): px per head row
        pass.setShape({ debugPrim: 1 });
        sc.figure({ face: s * 45 * D, continuous: false, clip, key: k, heightClass: 1 });
        const g = S.renderer.readGBuffer(); const rowsH = new Map();
        for (let i = 0; i < 320 * 256; i++) if (g.id[i] === 200) { const y = (i / 320) | 0; rowsH.set(y, (rowsH.get(y) || 0) + 1); }
        pass.setShape({ debugPrim: 0 });
        heads.push({ clip, k, s, rows: [...rowsH.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]) });
      }
      return { hs, heads };
    });
    assert.deepEqual(errors, []);
    await t.test('idle + run keys: 12–13 rows in all 8 facings (class 1), ≤ 2 of 72 at 14 (B2: 12 of 72)', () => {
      assert.deepEqual(r.hs.filter((x) => x.h < 12 || x.h > 14), []);
      assert.deepEqual(r.hs.filter((x) => x.clip === 'idle' && x.h !== 13), []);
      assert.ok(r.hs.filter((x) => x.h === 14).length <= 2, JSON.stringify(r.hs.filter((x) => x.h === 14)));
    });
    await t.test('upright heads rasterise as 4 rows, widest row 5 px (headSnap)', () => {
      for (const h of r.heads.filter((x) => x.clip === 'idle')) {
        assert.equal(h.rows.length, 4, JSON.stringify(h));
        assert.ok(Math.max(...h.rows) <= 5, JSON.stringify(h));
      }
    });
    await page.close();
  } finally { await browser.close(); await srv.close(); }
});
