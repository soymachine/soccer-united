// u71-roulette-keys.mjs — U71: contact sheet of a skill clip with the match motion in the animation editor (3D body + ball, one frame per key).
//   node tools/qa/u71-roulette-keys.mjs --out dir [--clip skill_roulette] [--yaw 200] [--elev 14] [--n 9]
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser } from './lib/harness.mjs';
const args = parseArgs(), out = ensureDir(path.resolve(ROOT, args.out)), N = +(args.n || 9), yaws = String(args.yaw || '200').split(',').map(Number), elev = +(args.elev || 14);
const srv = await startServer(), browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } }); page.on('pageerror', (e) => console.log(String(e)));
  await page.goto(`${srv.url}/index.html?scene=poses&clip=${args.clip || 'skill_roulette'}`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000 });
  const m = await page.evaluate(() => { const S = window.__SU.scene; S.setMotion(true); S.setBody3d('anat'); return S.motion(); });
  for (const yaw of yaws) for (let n = 0; n < N; n++) {
    await page.evaluate(([t, yaw, elev]) => { const S = window.__SU.scene; S.seek(t); S.st.yaw = yaw; S.st.elev = elev; S.st.zoom3d = 1.5; S.setBody3d('anat'); }, [m.dur_s * (n + 0.5) / N, yaw, elev]);
    const b = await page.locator('#poses-stagewrap').boundingBox();
    await page.screenshot({ path: path.join(out, `y${yaw}_${n}.png`), clip: { x: b.x, y: b.y + 44, width: b.width, height: b.height - 50 } });
  }
} finally { await browser.close(); srv.close?.(); }
