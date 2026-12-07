// u2-menus.mjs — U2: the 320×256 menu layouts centred in the fullscreen frame
// (title, options with ZOOM / PITCH SIZE, team select, pause over a zoomed match,
// a pitch-size match start per preset). Screenshots (device px) into --out.
//
//   node tools/qa/u2-menus.mjs [--out dir]

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U2/front'));
const VPS = [
  { name: '1920x1080', width: 1920, height: 1080, dpr: 1 },
  { name: '390x844p', width: 390, height: 844, dpr: 3, touch: true },
];
const srv = await startServer();
const browser = await launchBrowser();
const report = [];
let fails = 0;
try {
  for (const vp of VPS) {
    const ctxB = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.dpr, hasTouch: !!vp.touch, isMobile: !!vp.touch });
    await ctxB.addInitScript(() => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; });
    const page = await ctxB.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(`${srv.url}/index.html?seed=3`);
    await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
    const snap = async (name, js, n = 30) => {
      const info = await page.evaluate(async ([js, n]) => { if (js) await (0, eval)(js); __SU.loop.stepN(n); __SU.scene.render(1, 0);
        return { flow: __SU.game.flow(), frame: [__SU.layout.fw, __SU.layout.fh], scale: __SU.layout.scale, zoom: __SU.zoomInfo() }; }, [js, n]);
      const f = path.join(out, `menu_${vp.name}_${name}.png`);
      fs.writeFileSync(f, await page.screenshot({ scale: 'device' }));
      report.push({ vp: vp.name, name, ...info, file: rel(f) });
      console.log(vp.name, name, JSON.stringify(info));
      return info;
    };
    await snap('title', null);
    await snap('options', "__SU.game.nav({type:'fire'}); __SU.game.menus.go('options')");
    await snap('teams', "__SU.game.menus.go('play'); __SU.game.menus.openTeams('cpu')", 60);
    // a match zoomed in as far as it goes, then paused: menus need a frame holding 320×256
    await page.evaluate(() => __SU.game.startMatch({}));
    await page.waitForFunction(() => __SU.game.match(), null, { timeout: 30000, polling: 50 });
    const near = await snap('play_near', '__SU.game.setZoom(9)', 400);
    const pause = await snap('pause_near', "__SU.game.nav({type:'pause'})", 2);
    if (pause.frame[0] < 320 || pause.frame[1] < 256) { fails++; console.log('FAIL pause frame smaller than 320x256'); }
    await snap('resume_near', "__SU.game.nav({type:'pause'})", 2);
    // pitch-size presets: each starts a match on its pitch (far zoom shows it)
    for (const id of ['classic', 'medium', 'large', 'huge']) {
      const r = await page.evaluate(async (id) => {
        __SU.game.options.pitchSize = id; __SU.game.setZoom(-9);
        await __SU.game.startMatch({});
        const P = await import('/src/game/pitch.js');
        return { id, pitchScale: P.PITCH_SCALE, aux: __SU.game.match().state.aux.pitch, px: [P.PX.width, P.PX.length] };
      }, id);
      await snap(`pitch_${id}_far`, null, 200);
      if (Math.abs(r.pitchScale - r.aux) > 1e-9) { fails++; console.log('FAIL pitch mismatch', r); }
      report.push(r); console.log(JSON.stringify(r));
    }
    if (errs.length) { fails++; console.log('errors', errs); }
    await ctxB.close();
    void near;
  }
} finally { await browser.close(); await srv.close(); }
fs.writeFileSync(path.join(out, 'u2-menus.json'), JSON.stringify({ fails, report }, null, 1));
console.log(`fails ${fails}`);
process.exit(fails ? 1 : 0);
