// U69: character model v3 (the anatomical body with exact occlusion): opt-in, draws, legs never over the head, head size constant.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launchChromium } from './helpers/browser.mjs';

test('model v3: ?model=v3 in a match; in the editor what is behind the head stays behind it', { timeout: 90000 }, async (t) => {
  const browser = await launchChromium({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve(), errors = [];
  const open = async (q) => {
    const p = await browser.newPage({ viewport: { width: 900, height: 600 } });
    p.on('pageerror', (e) => errors.push(String(e))); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await p.goto(`${srv.url}/index.html?${q}`);
    await p.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000 });
    return p;
  };
  try {
    const M = await open('scene=match&cpu=1&seed=5&model=v3');
    assert.equal(await M.evaluate(() => { const S = window.__SU; return (S.renderer || S.scene.renderer || S.match?.renderer)?.charModel; }), 'v3');
    await M.close();
    const E = await open('scene=poses&model=compare3');
    const r = await E.evaluate(async () => {
      const S = window.__SU.scene, look = { skin: 0, hairColor: 'black', hairStyle: 'short' }, out = {};
      // black hair pixels of the figure's head: the widest black run's box; light skin pixels strictly inside its core
      const head = async (url) => {
        const im = new Image(); im.src = url; await im.decode();
        const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data, at = (x, y) => (y * c.width + x) * 4, black = (x, y) => d[at(x, y)] + d[at(x, y) + 1] + d[at(x, y) + 2] < 12, skin = (x, y) => d[at(x, y)] > 200 && d[at(x, y) + 2] > 60 && d[at(x, y) + 2] < 160;
        let best = [0, 0, 0];
        for (let y = 0; y < c.height; y++) for (let x = 0, n = 0; x <= c.width; x++) { if (x < c.width && black(x, y)) n++; else { if (n > best[0]) best = [n, x - n, y]; n = 0; } }
        const [w, x0, y] = best; let sk = 0;
        for (let yy = y - 3; yy <= y + 3; yy++) for (let x = x0 + 2; x < x0 + w - 2; x++) if (skin(x, yy)) sk++;
        return { w, sk };
      };
      for (const [k, p] of Object.entries({ run: { c: 'loco', t: 0.2, f: 6 }, slide: { c: 'slide', t: 0.5, f: 6 }, dive: { c: 'divehead', t: 0.5, f: 2 } })) { const q = S.modelShot({ ...p, look }); out[k] = { v2: await head(q.v2), v3: await head(q.v3) }; }
      return out;
    });
    t.diagnostic(JSON.stringify(r));
    assert.equal(r.slide.v3.sk, 0, 'no leg over the head from behind');
    // (measured in the dive: in the slide a black boot touches the black hair)
    assert.ok(Math.abs(r.dive.v3.w - r.run.v3.w) <= 1, 'the head keeps its size when he goes down');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close?.(); }
});
