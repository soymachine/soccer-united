#!/usr/bin/env node
// style-check.mjs — style-critic pixel checks that the scorer does not cover
// (SYNTHESIS §2.8 integer scaling / integer camera snapping, §8 S1 criteria).
//
//   node tools/qa/style-check.mjs [--round B1] [--scene pitch] [--cam 73,315] [--steps 48]
//
// 1. Crisp integer scaling: for viewports that give present scale ×1..×4 (plus
//    non-multiple sizes and DPR 1.5/2), screenshot the canvas and require that
//    the framed area equals readLowRes() nearest-upscaled by the layout scale
//    (0 mismatched device px), that every s×s block is uniform, and that the
//    letterbox is exactly letterboxRGB.
// 2. Scroll shimmer: step the camera 1 px at a time (+x, −x, +y, −y, diagonal)
//    with scene.setCam(); for each consecutive pair, the overlap of frame k+1
//    must equal frame k shifted by exactly the camera delta (0 changed px
//    beyond the expected shift). Also a sub-pixel (0.25 px) sweep: frames may
//    only change when Math.round(cam) changes, and then only by a rigid shift.
//
// Writes <round>/style/style-check.json and a few PNGs (low-res, screenshots).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser, openScene, readLowRes } from './lib/harness.mjs';
import { encodePNG, decodePNG } from './lib/png.mjs';

const W = 320, H = 256;
const args = parseArgs();
const round = args.round || 'scratch';
const sceneName = args.scene || 'pitch';
const [cx, cy] = String(args.cam || '73,315').split(',').map(Number);
const STEPS = Number(args.steps || 48);
const outDir = ensureDir(path.join(ROOT, 'docs/tracking/rounds', round, 'style'));

const T = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tuning/render.json'), 'utf8'));
const LB = T.frame?.letterboxRGB ?? [0, 0, 0];

/** Render the scene at camera (x, y) in hold mode and read the exact low-res frame. */
async function frameAt(page, x, y) {
  await page.evaluate(([x, y]) => { const S = window.__SU; S.scene.setCam(x, y); S.scene.render(1, 0); }, [x, y]);
  return readLowRes(page);
}

/** Count pixels in the overlap where b(x,y) != a(x+dx, y+dy) (camera moved by dx,dy). */
function shiftDiff(a, b, dx, dy) {
  let n = 0, bad = 0;
  for (let y = 0; y < H; y++) {
    const ya = y + dy; if (ya < 0 || ya >= H) continue;
    for (let x = 0; x < W; x++) {
      const xa = x + dx; if (xa < 0 || xa >= W) continue;
      const i = (y * W + x) * 4, j = (ya * W + xa) * 4;
      n++;
      if (a[j] !== b[i] || a[j + 1] !== b[i + 1] || a[j + 2] !== b[i + 2]) bad++;
    }
  }
  return { n, bad };
}
const same = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };

async function scrollChecks(browser, url) {
  const { page, ok, error } = await openScene(browser, url, { scene: sceneName, cam: `${cx},${cy}` }, { hold: true });
  if (!ok) throw new Error(`scene ${sceneName} failed: ${error}`);
  const lim = await page.evaluate(() => window.__SU.scene.limits);
  const dirs = { '+x': [1, 0], '-x': [-1, 0], '+y': [0, 1], '-y': [0, -1], 'diag+': [1, 1], 'diag-': [-1, -1] };
  const res = {};
  // Start with STEPS px of headroom inside the camera clamp in every direction
  // (the ref camera sits on the y clamp; a clamped step is not a scroll).
  const bx = Math.min(lim.x1 - STEPS, Math.max(lim.x0 + STEPS, cx)), by = Math.min(lim.y1 - STEPS, Math.max(lim.y0 + STEPS, cy));
  res.directionalStart = [bx, by];
  for (const [name, [dx, dy]] of Object.entries(dirs)) {
    let prev = await frameAt(page, bx, by), worst = 0, pairs = 0, overlap = 0, totalBad = 0;
    for (let k = 1; k <= STEPS; k++) {
      const cur = await frameAt(page, bx + k * dx, by + k * dy);
      const d = shiftDiff(prev, cur, dx, dy);
      worst = Math.max(worst, d.bad); totalBad += d.bad; overlap += d.n; pairs++;
      prev = cur;
    }
    res[name] = { pairs, overlapPx: overlap, changedBeyondShift: totalBad, worstPair: worst };
  }
  // Long pan along y across the whole pitch length, 1 px steps (grass tile + all markings scroll through).
  {
    let prev = await frameAt(page, cx, lim.y0), bad = 0, worst = 0, pairs = 0;
    for (let y = lim.y0 + 1; y <= lim.y1; y++) {
      const cur = await frameAt(page, cx, y);
      const d = shiftDiff(prev, cur, 0, 1); bad += d.bad; worst = Math.max(worst, d.bad); pairs++; prev = cur;
    }
    res.fullLengthPanY = { pairs, changedBeyondShift: bad, worstPair: worst, from: lim.y0, to: lim.y1 };
    let prevx = await frameAt(page, lim.x0, cy); bad = 0; worst = 0; pairs = 0;
    for (let x = lim.x0 + 1; x <= lim.x1; x++) {
      const cur = await frameAt(page, x, cy);
      const d = shiftDiff(prevx, cur, 1, 0); bad += d.bad; worst = Math.max(worst, d.bad); pairs++; prevx = cur;
    }
    res.fullWidthPanX = { pairs, changedBeyondShift: bad, worstPair: worst, from: lim.x0, to: lim.x1 };
  }
  // Sub-pixel sweep: 0.25 px steps; a frame may change only when the rounded camera changes, and only rigidly.
  {
    let prev = await frameAt(page, cx, cy), prevR = Math.round(cx), spurious = 0, badShift = 0, changes = 0;
    for (let k = 1; k <= 32; k++) {
      const x = cx + k * 0.25, r = Math.round(x);
      const cur = await frameAt(page, x, cy);
      if (r === prevR) { if (!same(prev, cur)) spurious++; }
      else { changes++; badShift += shiftDiff(prev, cur, r - prevR, 0).bad; }
      prev = cur; prevR = r;
    }
    res.subPixelX = { steps: 32, roundedChanges: changes, spuriousChanges: spurious, changedBeyondShift: badShift };
  }
  // World anchoring: frame at (cx+5, cy−7) must equal the ref-cam frame shifted by (5,−7) in the overlap.
  {
    const a = await frameAt(page, cx, cy), b = await frameAt(page, cx + 5, cy - 7);
    res.anchor_5_m7 = shiftDiff(a, b, 5, -7);
    fs.writeFileSync(path.join(outDir, 'lowres_refcam.png'), encodePNG(a, W, H));
  }
  await page.close();
  return res;
}

async function scaleChecks(browser, url) {
  const cases = [
    { w: 320, h: 256, dpr: 1 }, { w: 640, h: 512, dpr: 1 }, { w: 960, h: 768, dpr: 1 }, { w: 1280, h: 1024, dpr: 1 },
    { w: 1000, h: 700, dpr: 1 }, { w: 1366, h: 768, dpr: 1 }, { w: 1920, h: 1080, dpr: 1 },
    { w: 640, h: 512, dpr: 1.5 }, { w: 640, h: 512, dpr: 2 }, { w: 853, h: 600, dpr: 1.25 },
  ];
  const out = [];
  for (const c of cases) {
    const ctx = await browser.newContext({ viewport: { width: c.w, height: c.h }, deviceScaleFactor: c.dpr });
    const page = await ctx.newPage();
    await page.goto(`${url}/index.html?profile=legacy&scene=${sceneName}&cam=${cx},${cy}`);   // U1: style vs the ref = legacy scale
    await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 15000 });
    await page.waitForFunction(() => window.__SU.renderer?.stats.frames > 3, null, { timeout: 15000 });
    // Freeze: no key input, so the camera is static; read layout + low-res + screenshot.
    const layout = await page.evaluate(() => ({ ...window.__SU.layout }));
    const low = await readLowRes(page);
    const shot = decodePNG(await page.screenshot({ type: 'png' }));
    const sw = shot.w, sh = shot.h, sp = shot.rgba, ch = sp.length / (sw * sh);
    const s = layout.scale;
    let frameBad = 0, lbBad = 0, blockNonUniform = 0, framePx = 0;
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      const i = (y * sw + x) * ch;
      const fx = x - layout.x, fy = y - layout.y;
      const inFrame = fx >= 0 && fy >= 0 && fx < layout.w && fy < layout.h;
      if (inFrame) {
        framePx++;
        const j = (Math.floor(fy / s) * W + Math.floor(fx / s)) * 4;
        if (sp[i] !== low[j] || sp[i + 1] !== low[j + 1] || sp[i + 2] !== low[j + 2]) frameBad++;
        if (fx % s || fy % s) { const k = ((y - fy % s) * sw + (x - fx % s)) * ch; /* top-left device px of this block */ if (sp[i] !== sp[k] || sp[i + 1] !== sp[k + 1] || sp[i + 2] !== sp[k + 2]) blockNonUniform++; }
      } else if (sp[i] !== LB[0] || sp[i + 1] !== LB[1] || sp[i + 2] !== LB[2]) lbBad++;
    }
    const name = `present_${c.w}x${c.h}_dpr${c.dpr}`;
    if (c.dpr === 1 && c.w <= 1280 && c.h <= 1024 && c.w % 320 === 0) fs.writeFileSync(path.join(outDir, `${name}.png`), await page.screenshot({ type: 'png' }));
    out.push({ ...c, screenshot: [sw, sh], canvasDev: [layout.cw, layout.ch], scale: s, frameAt: [layout.x, layout.y], framePx, frameMismatch: frameBad, blockNonUniform, letterboxMismatch: lbBad });
    await ctx.close();
  }
  return out;
}

const t0 = Date.now();
const srv = await startServer();
const chromium = await launchBrowser();
try {
  const scroll = await scrollChecks(chromium, srv.url);
  const scale = await scaleChecks(chromium, srv.url);
  const result = { tool: 'style-check.mjs', round, scene: sceneName, cam: [cx, cy], ms: Date.now() - t0, scroll, scale };
  fs.writeFileSync(path.join(outDir, 'style-check.json'), JSON.stringify(result, null, 1) + '\n');
  console.log(JSON.stringify(result, null, 1));
  console.log(`wrote ${rel(path.join(outDir, 'style-check.json'))}`);
} finally {
  await chromium.close();
  await srv.close();
}
