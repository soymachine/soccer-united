// S2 characters in headless Chromium (skips without Playwright), SYNTHESIS §8:
//  - ?scene=ref: the 11 ref figures render (report() status ok + bboxes),
//    upright heights 12–13 px, the characters pass is ONE instanced draw,
//    palette-only output;
//  - ?scene=chars: boots (turntable + kits pages, no errors);
//  - flicker: a slowly turning figure (1° steps) never changes inside a facing
//    step when quantized (mask identical), and with continuous yaw no bbox
//    edge moves more than 1 px per step.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { serve, launchChromium, ROOT } from './helpers/browser.mjs';

const PAL = JSON.parse(fs.readFileSync(`${ROOT}/data/tuning/render.json`, 'utf8')).palette.base;

async function open(browser, url) {
  const page = await browser.newPage({ viewport: { width: 960, height: 768 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 20000 });
  await page.waitForFunction(() => window.__SU.renderer?.stats.frames > 2, null, { timeout: 20000 });
  return { page, errors };
}

test('characters in the browser (ref scene, chars scene, flicker)', async (t) => {
  const browser = await launchChromium();
  if (!browser) { t.skip('Playwright/Chromium unavailable'); return; }
  const srv = await serve();
  try {
    await t.test('ref scene: 11 figures, heights, one draw, palette-only', async () => {
      const { page, errors } = await open(browser, `${srv.url}/index.html?model=v1&scene=ref`);
      const r = await page.evaluate(() => {
        const S = __SU, rep = S.scene.report();
        const pass = S.renderer.getPass('characters'), st = S.renderer.stats;
        const orig = pass.draw; let draws = -1;
        pass.draw = (fc) => { const n0 = st.drawCalls; orig.call(pass, fc); draws = st.drawCalls - n0; };
        S.scene.render();
        pass.draw = orig;
        return { rep, count: pass.count, draws, px: Array.from(S.renderer.readLowRes()) };
      });
      assert.deepEqual(errors, []);
      const figs = r.rep.figures;
      assert.equal(figs.length, 11);
      for (const f of figs) {
        assert.equal(f.status, 'ok', `obj ${f.refObj} ${f.reason}`);
        assert.equal(f.bbox.length, 4);
        if (f.refObj !== 5) assert.ok(f.heightPx >= 12 && f.heightPx <= 13, `obj ${f.refObj} height ${f.heightPx}`);
      }
      assert.equal(r.count, 11);
      assert.equal(r.draws, 1, 'one instanced draw');
      for (let i = 0; i < r.px.length; i += 4) {
        const ok = PAL.some((c) => c[0] === r.px[i] && c[1] === r.px[i + 1] && c[2] === r.px[i + 2]);
        if (!ok) assert.fail(`off-palette pixel at ${i / 4}`);
      }
      await page.close();
    });

    await t.test('chars scene: turntable + kits boot without errors', async () => {
      for (const q of ['scene=chars', 'scene=chars&mode=kits&page=0', 'scene=chars&mode=kits&page=1']) {
        const { page, errors } = await open(browser, `${srv.url}/index.html?model=v1&profile=legacy&${q}`);
        const rep = await page.evaluate(() => __SU.scene.report());
        assert.deepEqual(errors, [], q);
        assert.ok(rep.figures > 0 && rep.figures <= 26, `${q}: ${rep.figures} figures`);
        for (const k of rep.kits) assert.ok(!k.error, `${k.team} ${k.kit}: ${k.error}`);
        await page.close();
      }
    });

    await t.test('flicker: slow turn, quantized and continuous', async () => {
      const { page } = await open(browser, `${srv.url}/index.html?model=v1&profile=legacy&scene=chars&spin=0`);
      const res = await page.evaluate(() => {
        const sc = __SU.scene, D = Math.PI / 180;
        const out = { quantChanges: 0, quantSteps: new Set(), contMaxEdge: 0, contWorst: null, heights: [] };
        let prevQ = null, prevStep = -1, prevB = null;
        for (let a = 0; a < 360; a += 1) {
          const q = sc.figure({ face: a * D, continuous: false, clip: 'idle', key: 0 });
          const key = q.mask.join(',');
          if (q.yawStep === prevStep && prevQ !== key) out.quantChanges++;
          prevQ = key; prevStep = q.yawStep; out.quantSteps.add(q.yawStep);
          if (a % 45 === 0) out.heights.push(q.h);
          const c = sc.figure({ face: a * D, continuous: true, clip: 'idle', key: 0 });
          if (prevB) {
            const e = Math.max(...c.bbox.map((v, i) => Math.abs(v - prevB[i])));
            if (e > out.contMaxEdge) { out.contMaxEdge = e; out.contWorst = a; }
          }
          prevB = c.bbox;
        }
        out.quantSteps = out.quantSteps.size;
        return out;
      });
      assert.equal(res.quantSteps, 8);
      assert.equal(res.quantChanges, 0, 'quantized facing: no change inside a step');
      assert.ok(res.contMaxEdge <= 1, `continuous yaw: bbox edge moved ${res.contMaxEdge} px at ${res.contWorst}°`);
      for (const h of res.heights) assert.ok(h >= 12 && h <= 14, `idle facing height ${h}`);
      await page.close();
    });
  } finally {
    await browser.close();
    await srv.close();
  }
});
