// B2-fix-render regression tests (style / perf critic fixes):
//  Node
//  - shirt-vs-skin guard: NED orange is stepped away from every lit skin tone
//    (dE ≥ skinClashDE), other kits are untouched;
//  - characterCaster emits through enc.S / enc.emit (allocation-free path) the
//    same capsules / disc as the plain projection (13 limbs + head per figure);
//  Browser (skips without Playwright)
//  - a ramp defined lazily INSIDE a pass is visible in the same frame's resolve
//    (the face ramp of the first frame rendered black eyes on the kits pages);
//  - CRO checks are a 1-px screen checker on the torso (neighbours alternate).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { serve, launchChromium, ROOT } from './helpers/browser.mjs';
import { createCharacterView, SKIN_RAMPS } from '../src/game/view/characters.js';
import { createPalette } from '../src/engine/render/palette.js';
import { characterCaster } from '../src/engine/render/passes/shadow.js';
import { createSun } from '../src/engine/light/sun.js';
import { deltaE, hexToRgb } from '../src/engine/math/oklab.js';
import { SX, SY } from '../src/engine/render/projection.js';

const read = (p) => JSON.parse(fs.readFileSync(`${ROOT}/${p}`, 'utf8'));
const T = { render: read('data/tuning/render.json'), anim: read('data/tuning/anim.json') };

test('shirt-vs-skin guard (skinClashDE): NED stepped, others untouched', () => {
  const cv = createCharacterView({ T, palette: createPalette(T.render.palette) });
  const min = T.render.characters.skinClashDE;
  assert.ok(min > 0);
  const lit = SKIN_RAMPS.map((t) => t[0]);
  const ned = cv.readable(hexToRgb('#F05030'), true, true);
  assert.ok(ned.steps > 0, 'NED orange stepped');
  assert.ok(Math.min(...lit.map((s) => deltaE(ned.rgb, s))) >= min, `NED skin dE ${ned.skinDE}`);
  assert.ok(ned.dE >= T.render.characters.readabilityMinDE, 'still readable on grass');
  // white / red / navy are far from skin: unchanged by the skin term
  for (const hex of ['#F0F0F0', '#E00000', '#102060']) {
    assert.deepEqual(cv.readable(hexToRgb(hex), true, true).rgb, cv.readable(hexToRgb(hex), true, false).rgb, hex);
  }
  // guard off (ref fixture) → never stepped
  assert.equal(cv.readable(hexToRgb('#F05030'), false, true).steps, 0);
});

test('characterCaster: enc.S / enc.emit carries the projected limb capsules', () => {
  const sun = createSun(T.render.light);
  const prims = [];
  const enc = {
    light: { kind: 'sun' }, sun, S: new Float64Array(16),
    emit(kind) { prims.push([kind, ...enc.S]); return true; },
  };
  const joints = new Float32Array(18 * 3);
  for (let j = 0; j < 18; j++) { joints[j * 3] = 0.01 * j; joints[j * 3 + 1] = -0.02 * j; joints[j * 3 + 2] = 0.1 * j; }
  enc.view = { characters: [{ joints, rootPx: [100, 200] }, { joints, rootPx: [0, 0], flags: 16 }] };
  const cc = characterCaster(T);
  cc.castShadow(enc);
  assert.equal(prims.length, 14, '13 capsules + head disc (NO_SHADOW figure skipped)');
  assert.equal(prims.filter((p) => p[0] === 1).length, 13);
  assert.equal(prims[13][0], 0);
  // head disc centre = sun projection of joint 3 from the root pixel centre (+ origin_px)
  const CS = T.render.shadow.character, o = CS.origin_px || [0.5, 0.5], os = CS.offsetScale || [1, 1];
  const k = sun.offsetPx(1, [0, 0]);
  const hx = SX * ((100 + o[0]) / SX + joints[9]) + k[0] * os[0] * joints[11];
  const yd = CS.yDepthScale ?? 1;   // B3: ground-y depth scale of the joints (shadow feet under the drawn feet)
  const hy = SY * ((200 + o[1]) / SY + yd * joints[10]) + k[1] * os[1] * joints[11];
  assert.ok(Math.abs(prims[13][5] - hx) < 1e-9 && Math.abs(prims[13][6] - hy) < 1e-9, 'head disc centre');
  // every capsule's bounding rect contains both end points
  for (const p of prims.slice(0, 13)) {
    const [, x0, y0, x1, y1, ax, ay, bx, by] = p;
    assert.ok(x0 <= Math.min(ax, bx) && x1 >= Math.max(ax, bx) && y0 <= Math.min(ay, by) && y1 >= Math.max(ay, by));
  }
});

test('renderer: ramps defined inside a pass; CRO checks on the screen grid', async (t) => {
  const browser = await launchChromium();
  if (!browser) { t.skip('Playwright/Chromium unavailable'); return; }
  const srv = await serve();
  const open = async (q) => {
    const page = await browser.newPage({ viewport: { width: 960, height: 768 } });
    await page.goto(`${srv.url}/index.html?${q}`);
    await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 20000 });
    await page.waitForFunction(() => window.__SU.renderer?.stats.frames > 2, null, { timeout: 20000 });
    return page;
  };
  try {
    await t.test('a ramp defined during the characters pass resolves in the same frame', async () => {
      const page = await open('scene=chars&mode=kits&page=0');
      const r = await page.evaluate(() => {
        const S = __SU, r = S.renderer, pal = r.palette, pass = r.getPass('characters');
        S.loop?.stop?.();
        const c = S.scene.view.characters[0];
        const orig = pass.draw;
        let id = -1;
        pass.draw = (fc) => { id = pal.defineRamp('b2fix:lazy', [9, 9, 9, 9]); c.ramps.shirt = id; orig.call(pass, fc); };
        r.frame(S.scene.view);
        pass.draw = orig;
        const g = r.readGBuffer(), px = r.readLowRes();
        let n = 0, red = 0;
        for (let i = 0; i < g.ramp.length; i++) if (g.ramp[i] === id) { n++; if (px[i * 4] === 240 && px[i * 4 + 1] === 0 && px[i * 4 + 2] === 0) red++; }
        return { n, red };
      });
      assert.ok(r.n > 5, `${r.n} px of the lazily defined ramp`);
      assert.equal(r.red, r.n, 'all of them resolve to its colour in the same frame');
      await page.close();
    });

    await t.test('CRO home checks alternate pixel by pixel on the torso', async () => {
      const page = await open('scene=chars&mode=kits&page=5');
      const r = await page.evaluate(() => {
        const S = __SU, r = S.renderer, pal = r.palette;
        const a = pal.ramp('kit:CRO:home:shirt'), b = pal.ramp('kit:CRO:home:shirt2');
        const g = r.readGBuffer(), W = 320;
        // horizontal neighbour pairs inside the shirt (either colour): a checker alternates
        let diff = 0, pairs = 0, white = 0;
        for (let i = 0; i < g.ramp.length; i++) {
          const v = g.ramp[i];
          if (v === b) white++;
          if ((v !== a && v !== b) || (i % W) === W - 1) continue;
          const w = g.ramp[i + 1];
          if (w !== a && w !== b) continue;
          pairs++; if (w !== v) diff++;
        }
        return { diff, pairs, white };
      });
      assert.ok(r.pairs > 10 && r.white > 10, JSON.stringify(r));
      assert.ok(r.diff / r.pairs >= 0.5, `alternating neighbour pairs ${r.diff}/${r.pairs}`);
      await page.close();
    });
  } finally {
    await browser.close();
    await srv.close();
  }
});
