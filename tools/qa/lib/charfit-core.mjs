// charfit-core.mjs — shared page harness for the S2 character fitter
// (tools/qa/charfit.mjs) and ad-hoc fit experiments (B3/sprite-refit).
//
// open() starts the static server + headless Chromium on ?scene=ref (hold
// mode) and installs window.__fit.score(figIdx?) in the page: per ref figure
// { obj, exact, iou, body, shIoU, h, hRef } computed exactly like
// tools/ref/score.py (exact over refBBox; silhouette = non-grass, non-line,
// non-shadow px; keeper: idx 7 inside the body box is body; shadow IoU over
// the idx-7 px inside refBBox), plus whole-frame shadow IoU (`frameShadow`).
// Handles: setShape(partial) (characters pass), setShadow(partial) (rebuilds
// the characters' shadow caster from T.render.shadow.character + partial),
// setPose(obj, spec), score(), png(path), rig(fnSrc, arg), eval(fn, arg).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, launchBrowser, openScene } from './harness.mjs';
import { decodePNG, encodePNG } from './png.mjs';

export const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..') + '/';

export async function open({ scene = 'ref' } = {}) {
  const srv = await startServer(); const browser = await launchBrowser({});
  const o = await openScene(browser, srv.url, { scene, seed: '1' }, { hold: true });
  if (!o.ok) throw new Error(o.error);
  const page = o.page;
  const ref = decodePNG(fs.readFileSync(R + 'ref/soccer_ref.png'));
  const fx = JSON.parse(fs.readFileSync(R + 'data/refscene.json'));
  const T = JSON.parse(fs.readFileSync(R + 'data/tuning/render.json'));
  await page.evaluate(({ refRGBA, fx, base }) => {
    const pal = base; const W = 320, H = 256;
    const idxOf = (px, i) => { for (let p = 0; p < pal.length; p++) if (pal[p][0] === px[i * 4] && pal[p][1] === px[i * 4 + 1] && pal[p][2] === px[i * 4 + 2]) return p; return 255; };
    const toIdx = (px) => { const out = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) out[i] = idxOf(px, i); return out; };
    const ri = toIdx(Uint8Array.from(refRGBA));
    const lines = new Uint8Array(W * H);
    for (const [y, [x0, x1]] of Object.entries(fx.score.lineRows)) for (let x = x0; x <= x1; x++) lines[+y * W + x] = 1;
    for (const [x, [y0, y1]] of Object.entries(fx.score.lineCols)) for (let y = y0; y <= y1; y++) lines[y * W + +x] = 1;
    const keeperBody = new Uint8Array(W * H);
    for (const f of fx.figures) if (f.kind === 'keeper') { const b = f.refBodyBBox; for (let y = b[1]; y <= b[3]; y++) for (let x = b[0]; x <= b[2]; x++) keeperBody[y * W + x] = 1; }
    const isG = (v) => v === 0 || v === 1 || v === 2;
    // 0 grass/line, 1 body, 2 shadow (score.py silhouette())
    function cls(idx, f, x, y) {
      const i = y * W + x; const v = idx[i];
      if (isG(v) || lines[i]) return 0;
      if (f.kind === 'keeper') { const b = f.refBodyBBox; const inb = x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]; return (inb || v !== 7) ? 1 : 2; }
      return v !== 7 ? 1 : 2;
    }
    let refSh = 0; for (let i = 0; i < W * H; i++) if (ri[i] === 7 && !keeperBody[i]) refSh++;
    window.__fit = {
      score(figIdx) {
        const S = window.__SU; S.scene.render();
        const ii = toIdx(S.renderer.readLowRes());
        let I = 0, U = 0, rs = 0;
        for (let i = 0; i < W * H; i++) { if (keeperBody[i]) continue; const a = ri[i] === 7, b = ii[i] === 7; if (a && b) I++; if (a || b) U++; if (b) rs++; }
        const res = [];
        fx.figures.forEach((f, k) => {
          if (figIdx != null && !figIdx.includes(k)) { res.push(null); return; }
          const [x0, y0, x1, y1] = f.refBBox; let n = 0, m = 0, bI = 0, bU = 0, sI = 0, sU = 0, nb = 0, mb = 0;
          for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            n++; if (ri[y * W + x] === ii[y * W + x]) m++;
            const a = cls(ri, f, x, y), b = cls(ii, f, x, y);
            if (a === 1 && b === 1) bI++; if (a === 1 || b === 1) bU++;
            if (a === 2 && b === 2) sI++; if (a === 2 || b === 2) sU++;
            if (a === 1) { nb++; if (ri[y * W + x] === ii[y * W + x]) mb++; }
          }
          let top = 1e9, bot = -1;
          for (let y = Math.max(0, y0 - 2); y <= Math.min(H - 1, y1 + 2); y++) for (let x = x0; x <= x1; x++) if (cls(ii, f, x, y) === 1) { if (y < top) top = y; if (y > bot) bot = y; }
          const rb = f.refBodyBBox; const hRef = rb[3] - rb[1] + 1, hR = bot - top + 1;
          res.push({ obj: f.refObj, exact: m / n, iou: bU ? bI / bU : 0, body: nb ? mb / nb : 0, shIoU: sU ? sI / sU : 1, h: hR, hRef });
        });
        res.frameShadow = U ? I / U : 1; res.shadowPx = [refSh, rs];
        return { figs: res, frameShadow: res.frameShadow, shadowPx: res.shadowPx };
      },
    };
  }, { refRGBA: Array.from(ref.rgba), fx, base: T.palette.base });
  return { page, browser, srv, fx, T,
    async setShape(s) { await page.evaluate((s) => window.__SU.renderer.getPass('characters').setShape(s), s); },
    async setShadow(s) {
      await page.evaluate(async (s) => {
        const m = await import('/src/engine/render/passes/shadow.js');
        const S = window.__SU, sp = S.renderer.getPass('shadow');
        const T = S.T; T.render.shadow.character = Object.assign({}, T.render.shadow.character, s);
        if (sp.__cc) sp.removeCaster(sp.__cc); else sp.removeCaster(sp.builtin.characters);
        sp.__cc = sp.addCaster(m.characterCaster(T));
      }, s);
    },
    async setPose(obj, spec) { await page.evaluate(({ obj, spec }) => { const sc = window.__SU.scene; sc.poses[obj] = spec; sc.poseAll(); }, { obj, spec }); },
    async score(figs = null) { const r = await page.evaluate((f) => window.__fit.score(f), figs); const a = r.figs; a.frameShadow = r.frameShadow; a.shadowPx = r.shadowPx; return a; },
    async png(p) { const px = await page.evaluate(() => { window.__SU.scene.render(); return Array.from(window.__SU.renderer.readLowRes()); }); fs.writeFileSync(p, encodePNG(Uint8Array.from(px), 320, 256)); },
    async rig(fn, arg) { await page.evaluate(({ fn, arg }) => { const sc = window.__SU.scene; (new Function('rig', 'arg', fn))(sc.cv.rig, arg); sc.poseAll(); }, { fn, arg }); },
    async close() { await browser.close(); await srv.close(); } };
}

/** One-line summary: obj:exact%/IoU/body%/shadowIoU. */
export const summary = (r) => r.filter(Boolean).map((x) => `${x.obj}:${(x.exact * 100).toFixed(0)}/${x.iou.toFixed(2)}/${(x.body * 100).toFixed(0)}/${x.shIoU.toFixed(2)}`).join(' ');
/** Means over the figures: { ex, iou, sh }. */
export function means(r) {
  const f = r.filter(Boolean), n = f.length || 1;
  return { ex: f.reduce((a, x) => a + x.exact, 0) / n, iou: f.reduce((a, x) => a + x.iou, 0) / n, sh: f.reduce((a, x) => a + x.shIoU, 0) / n };
}

/** Primitive-id grid of the figures (debugPrim): one char per px, '.' = none. Letters: H head, c chin,
 *  T torso, S shorts, a/A upper arm L/R, f/F forearm L/R, h/j hand L/R, t/u thigh L/R, s/z shin L/R, b/B boot L/R. */
export async function primGrid(h, box) {
  await h.setShape({ debugPrim: 1 });
  const g = await h.page.evaluate((box) => {
    const S = window.__SU; S.scene.render(); const gb = S.renderer.readGBuffer(); const L = 'HcTSaAfFhjtuszbB';
    const out = []; for (let y = box[1]; y <= box[3]; y++) { let s = ''; for (let x = box[0]; x <= box[2]; x++) { const v = gb.id[y * 320 + x] - 200; s += v >= 0 && v < 16 ? L[v] : '.'; } out.push(s); } return out;
  }, box);
  await h.setShape({ debugPrim: 0 });
  return g;
}
