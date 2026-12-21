// POSE INSPECTOR / ANIMATION EDITOR in the browser (headless Chromium; skipped without Playwright):
//  (U59: the sheet lives in the FOTOGRAMAS drawer, the report form in the NOTAS tab, the frame
//   buttons in the transport bar — tests/u59-pose-editor-browser.test.mjs covers the new editor)
//  - ?scene=poses boots without errors, the sheet is 8 facings × the clip's keys through the real
//    renderer, a tap on a sheet cell selects that clip time + facing, the detail figure is drawn;
//  - REPORT DEFECT with a note → the list + localStorage; EXPORT → JSON (download + text box)
//    with the joints and the PNG; DELETE; IMPORT (paste) brings it back; OPEN re-poses exactly
//    that case (same joints); ?report=<id> opens it after a reload;
//  - ?debug=true match: pause → CAPTURE POSES saves every visible figure; the inspector shows the
//    capture's figures one by one and reports one; DEBUG → POSES opens the inspector.
// Screenshots go to SU_SHOT_DIR when set.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { serve, launchChromium } from './helpers/browser.mjs';

const SHOTS = process.env.SU_SHOT_DIR || null;
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };

async function boot(ctx, url, waitGame = false) {
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.waitForFunction((g) => window.__SU && (window.__SU.ready || window.__SU.error) && (!g || window.__SU.game || window.__SU.error), waitGame, { timeout: 30000, polling: 50 });
  return { page, errors };
}
const ticks = (page, n) => page.evaluate((k) => new Promise((res) => { const t0 = __SU.loop?.tick ?? 0; const f = () => ((__SU.loop?.tick ?? 0) - t0 >= k ? res() : requestAnimationFrame(f)); f(); }), n);

test('pose inspector: sheet, detail, report, export / import, match capture', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: srv.url });
    let { page, errors } = await boot(ctx, `${srv.url}/index.html?scene=poses&clip=run`);
    await page.evaluate(() => { localStorage.removeItem('su.poseReports'); localStorage.removeItem('su.poseCaptures'); });
    assert.equal(await page.evaluate(() => __SU.error), null);
    let s = await page.evaluate(() => __SU.scene.state());
    assert.equal(s.spec.clip, 'run');
    assert.equal(s.cells, 64, '8 facings × 8 run keys');
    assert.ok(s.bbox && s.bbox.h >= 18 && s.bbox.h <= 34, `detail figure drawn ${JSON.stringify(s.bbox)}`);

    // pick the shot clip in the DOM select, then tap the cell (facing 5 NW, key 5)
    await page.selectOption('#poses-root select[title="clip"]', 'shot');
    await page.click('#poses-frames');                    // U59: the sheet is in the drawer, hidden until asked for
    await page.evaluate(() => __SU.scene.renderNow());
    const cell = await page.evaluate(() => __SU.scene.cells().find((c) => c.row === 5 && c.col === 5));
    const box = await page.locator('#poses-sheet').boundingBox();
    await page.mouse.click(box.x + cell.x + cell.w / 2, box.y + cell.y + cell.h / 2);
    s = await page.evaluate(() => __SU.scene.state());
    assert.equal(s.spec.clip, 'shot'); assert.equal(s.spec.yawStep, 5); assert.equal(s.key, 5);
    assert.ok(s.bbox, 'shot figure drawn');
    // frame / facing buttons and the angle slider (GAME quantization keeps the step near a boundary)
    await page.click('#poses-next');
    assert.equal((await page.evaluate(() => __SU.scene.state())).key, 6);
    await page.click('#poses-prev');
    s = await page.evaluate(() => __SU.scene.set({ angle_deg: 225 + 22.5 + 3 }));
    assert.equal(s.spec.yawStep, 5, 'hysteresis keeps step 5 just past the boundary');
    s = await page.evaluate(() => __SU.scene.set({ angle_deg: 225 }));
    await shot(page, 'poses-desk-top');

    // REPORT DEFECT with a note (U59: NOTAS tab, CASO DE DEFECTO)
    await page.click('#poses-tab-notas');
    await page.fill('#poses-note', 'left leg vanishes behind the right one');
    await page.click('#poses-report');
    s = await page.evaluate(() => __SU.scene.state());
    assert.equal(s.reports, 1);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('su.poseReports')));
    assert.equal(saved.length, 1);
    const rep = saved[0];
    assert.equal(rep.note, 'left leg vanishes behind the right one');
    assert.equal(rep.clip, 'shot'); assert.equal(rep.frameKey, 5); assert.equal(rep.yawStep, 5); assert.equal(rep.angle_deg, 225);
    assert.equal(rep.joints.length, 54);
    assert.match(rep.png, /^data:image\/png;base64,/);
    assert.match(rep.png3d, /^data:image\/jpeg;base64,/);
    assert.equal(await page.locator('#poses-list .rep').count(), 1);
    await page.locator('#poses-list').scrollIntoViewIfNeeded();
    await shot(page, 'poses-desk-list');

    // EXPORT: download + text box
    const dl = page.waitForEvent('download', { timeout: 10000 });
    await page.click('#poses-export');
    const download = await dl;
    assert.match(download.suggestedFilename(), /^su-poses-\d{8}-\d{4}\.json$/);
    const fileText = fs.readFileSync(await download.path(), 'utf8');
    const boxText = await page.evaluate(() => document.querySelector('#poses-overlay textarea').value);
    assert.equal(fileText, boxText);
    const bundle = JSON.parse(boxText);
    assert.equal(bundle.format, 'soccer-united-pose-reports');
    assert.equal(bundle.reports.length, 1);
    assert.deepEqual(bundle.reports[0].joints, rep.joints);
    await page.click('#poses-overlay button[data-act="close"]');

    // DELETE, then IMPORT the exported text → back; OPEN → the same case
    await page.evaluate(() => __SU.scene.set({ clip: 'idle', yawStep: 0 }));
    await page.click('#poses-list .rep button[data-act="delete"]');
    assert.equal((await page.evaluate(() => __SU.scene.state())).reports, 0);
    await page.click('#poses-import');
    await page.fill('#poses-overlay textarea', boxText);
    await page.click('#poses-overlay button[data-act="apply"]');
    assert.equal(await page.evaluate(() => !!document.querySelector('#poses-overlay')), false);
    assert.equal((await page.evaluate(() => __SU.scene.state())).reports, 1);
    await page.click('#poses-list .rep button[data-act="open"]');
    s = await page.evaluate(() => __SU.scene.state());
    assert.equal(s.spec.clip, 'shot'); assert.equal(s.spec.yawStep, 5); assert.equal(s.key, 5);
    assert.doesNotMatch(s.msg, /CHANGED/);
    const same = await page.evaluate((j) => { const p = __SU.scene.posed(); return Math.max(...j.map((v, i) => Math.abs(v - p.joints[i]))); }, rep.joints);
    assert.ok(same < 1e-5, `re-posed joints ${same}`);
    assert.deepEqual(errors, []);

    // reload with ?report=<id>
    const b = await boot(ctx, `${srv.url}/index.html?scene=poses&report=${rep.id}`);
    s = await b.page.evaluate(() => __SU.scene.state());
    assert.equal(s.spec.clip, 'shot'); assert.equal(s.spec.yawStep, 5); assert.equal(s.key, 5);
    assert.deepEqual(b.errors, []);
    await b.page.close();

    // ---- ?debug=true match: pause → CAPTURE POSES
    await page.close();
    ({ page, errors } = await boot(ctx, `${srv.url}/index.html?debug=true&seed=7`, true));
    await page.evaluate(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }; });   // no real tab in the test
    await page.evaluate(() => __SU.game.startMatch({}));
    await ticks(page, 90);
    await page.evaluate(() => __SU.game.nav({ type: 'pause' }));
    assert.equal(await page.evaluate(() => __SU.game.flow()), 'match:pause');
    const labels = await page.evaluate(() => __SU.game.menus.items().map((i) => i.label));
    const ci = labels.indexOf('CAPTURE POSES');
    assert.ok(ci >= 0, `CAPTURE POSES in ${labels}`);
    await page.evaluate((k) => { __SU.game.menus.sel = k; }, ci);
    await page.evaluate(() => __SU.game.nav({ type: 'fire' }));
    await page.waitForFunction(() => !!document.querySelector('#su-pose-capture'), null, { timeout: 10000 });
    await shot(page, 'poses-capture-box');
    const caps = await page.evaluate(() => JSON.parse(localStorage.getItem('su.poseCaptures') || '[]'));
    assert.equal(caps.length, 1);
    const cap = caps[0];
    assert.equal(cap.format, 'soccer-united-pose-capture');
    assert.ok(cap.figures.length >= 4, `visible figures ${cap.figures.length}`);
    const f0 = cap.figures.find((f) => f.player);
    assert.ok(f0 && f0.joints.length === 54 && f0.anim && f0.ramps.shirt.length === 4 && f0.yawStep >= 0);
    // each captured draw is exactly the drawn one
    const exact = await page.evaluate((f) => { const d = __SU.game.match().mv.draws[f.index]; return Math.max(...f.joints.map((v, i) => Math.abs(v - d.joints[i]))); }, f0);
    assert.ok(exact < 1e-5);
    assert.deepEqual(await page.evaluate(() => window.__opened), [`/index.html?scene=poses&capture=${cap.id}`]);
    assert.equal(await page.getAttribute('#su-pose-capture a[data-act="open"]', 'href'), `/index.html?scene=poses&capture=${cap.id}`);
    // DEBUG → POSES button opens the inspector
    await page.click('#su-pose-capture button[data-act="close"]');
    await page.evaluate(() => { const i = __SU.game.menus.items().findIndex((x) => x.label === 'DEBUG'); __SU.game.menus.sel = i; __SU.game.nav({ type: 'fire' }); });
    assert.equal(await page.evaluate(() => __SU.game.menus.screen), 'debug');
    await page.evaluate(() => { window.open = (u) => { window.__opened.push(u); return {}; }; const n = __SU.debugTune.rows().length; __SU.debugTune.sel = n - 6; __SU.game.nav({ type: 'fire' }); });
    assert.equal(await page.evaluate(() => window.__opened.at(-1)), '/index.html?scene=poses');
    assert.deepEqual(errors, []);
    await page.close();

    // the inspector on that capture: figures one by one, a report from a captured figure
    const c = await boot(ctx, `${srv.url}/index.html?scene=poses&capture=${cap.id}`);
    s = await c.page.evaluate(() => __SU.scene.state());
    assert.equal(s.source, 'capture'); assert.equal(s.capture.n, cap.figures.length);
    assert.equal(s.cells, cap.figures.length);
    s = await c.page.evaluate(() => __SU.scene.selectFigure(1));
    assert.equal(s.capSel, 1); assert.ok(s.bbox, 'captured figure drawn');
    await c.page.evaluate(() => __SU.scene.stepFacing(1));
    await shot(c.page, 'poses-capture-inspector');
    const r2 = await c.page.evaluate(() => { const r = __SU.scene.report('captured: arm clipped'); return { source: r.source, n: r.joints.length, yaw: r.yawStep, from: r.turnedFrom || null }; });
    assert.equal(r2.source, 'capture'); assert.equal(r2.n, 54); assert.ok(r2.from);
    assert.deepEqual(c.errors, []);
    await c.page.evaluate(() => { localStorage.removeItem('su.poseReports'); localStorage.removeItem('su.poseCaptures'); });
    await ctx.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});
