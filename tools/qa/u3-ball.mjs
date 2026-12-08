// u3-ball.mjs — U3 owner items 1 + 2 (D-U3-front-1/2): the ball pattern rolls
// with the ball's motion, and the ball casts a small ground shadow at z = 0.
//
// Opens the REAL game (?go=match, hold mode), lets the match run into play,
// then puts the ball in free space and sets its velocity (QA only; the sim
// keeps stepping normally). For each case it steps ONE tick per frame,
// renders, and crops the frame around the ball:
//   roll    ground ball 9 m/s to the right            (z = 0)
//   rollUp  ground ball 7 m/s up the screen            (z = 0)
//   lob     lofted ball 14 m/s + vz 9 m/s              (airborne)
//   rest    ball at rest (pattern must NOT change; shadow crescent visible)
// Per frame: the ball block (from the ball pass centre) is classified into
// white / grey / black pixels; `changed` = block pixels that differ from the
// previous frame; `shadow` = shadow-colour pixels within 3 px outside the
// ball disc. Writes strips (×6 nearest) and u3-ball.json into --out.
//
//   node tools/qa/u3-ball.mjs [--out docs/tracking/rounds/U3/front] [--frames 10]

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser, openScene } from './lib/harness.mjs';
import { encodePNG, upscale } from './lib/png.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U3/front'));
const NF = Number(args.frames || 10);
const CW = 36, CH = 30, UP = 6;

const CASES = [
  { name: 'roll', vx: 9, vy: 0, vz: 0, z: 0 },
  { name: 'rollUp', vx: 0, vy: -7, vz: 0, z: 0 },
  { name: 'lob', vx: 10, vy: -6, vz: 9, z: 0.05 },
  { name: 'rest', vx: 0, vy: 0, vz: 0, z: 0 },
];

const srv = await startServer();
const browser = await launchBrowser();
const report = { date: new Date().toISOString(), cases: [] };
let fails = 0;
try {
  const { page, ok, error, console: cons } = await openScene(browser, srv.url, { go: 'match', home: 'BRA', away: 'ARG', seed: 7 }, { hold: true, viewport: { width: 1280, height: 720 } });
  if (!ok) throw new Error(`open failed: ${error}`);
  await page.waitForFunction(() => window.__SU.game?.match(), null, { timeout: 30000, polling: 50 });
  await page.evaluate(() => { __SU.loop.stepN(900); });
  for (const c of CASES) {
    const frames = await page.evaluate(({ c, NF, CW, CH }) => {
      const m = __SU.game.match(), st = m.state, b = st.ball;
      // a free spot: farthest grid point from every player in the middle third
      let best = null, bd = -1;
      for (let gx = 0.3; gx <= 0.7; gx += 0.05) for (let gy = 0.35; gy <= 0.65; gy += 0.05) {
        const x = gx * 90, y = gy * 146; let d = 1e9;
        for (const p of st.players) { if (p.sentOff) continue; const dd = (p.x - x) ** 2 + (p.y - y) ** 2; if (dd < d) d = dd; }
        if (d > bd) { bd = d; best = [x, y]; }
      }
      const W = st.aux?.width || 90.67;
      void W;
      b.x = best[0]; b.y = best[1]; b.z = c.z; b.vx = c.vx; b.vy = c.vy; b.vz = c.vz; b.spin = 0; b.owner = -1; b.flags = 0;
      m.cam.reset?.(st);
      const r = __SU.renderer, bp = r.getPass('ball');
      const res = [];
      for (let f = 0; f < NF; f++) {
        __SU.loop.stepN(1);
        __SU.scene.render(1, 1 / 60);
        const px = r.readLowRes(), [fw] = r.frameSize;
        const cx = bp.centre[0], cy = bp.centre[1];
        const crop = new Array(CW * CH * 4);
        for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
          const sx = cx - (CW >> 1) + x, sy = cy - (CH >> 1) + y, d = (y * CW + x) * 4;
          const s = (sy * fw + sx) * 4;
          for (let k = 0; k < 4; k++) crop[d + k] = sx >= 0 && sy >= 0 && sx < fw ? px[s + k] : 0;
        }
        // ball block 6x6 around the centre corner + ring for the shadow
        const block = [];
        let shadow = 0;
        for (let y = -6; y < 6; y++) for (let x = -6; x < 6; x++) {
          const sx = cx + x, sy = cy + y, s = (sy * fw + sx) * 4;
          const rgb = [px[s], px[s + 1], px[s + 2]];
          const dx = x + 0.5, dy = y + 0.5, inBall = dx * dx + dy * dy < 9;
          if (inBall) block.push(rgb.join(','));
          else if (rgb[0] === 0 && rgb[1] === 48 && rgb[2] === 0 && dx * dx + dy * dy < 36) shadow++;
        }
        res.push({ tick: st.tick, x: +b.x.toFixed(3), y: +b.y.toFixed(3), z: +b.z.toFixed(3), v: +Math.hypot(b.vx, b.vy).toFixed(2), owner: b.owner,
          centre: [cx, cy], block, shadow, rot: (m.mv ? m.mv.ballView.ball.rot : [1, 0, 0, 0]).map((v) => +v.toFixed(4)), crop });
      }
      return res;
    }, { c, NF, CW, CH });
    // strip
    const SW = CW * NF;
    const strip = new Uint8Array(SW * CH * 4);
    frames.forEach((f, i) => { for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) for (let k = 0; k < 4; k++) strip[(y * SW + i * CW + x) * 4 + k] = (x === CW - 1 && k < 3) ? 255 : f.crop[(y * CW + x) * 4 + k]; });
    const png = path.join(out, `ball_${c.name}_x${UP}.png`);
    fs.writeFileSync(png, encodePNG(upscale(strip, SW, CH, UP), SW * UP, CH * UP));
    const changed = frames.slice(1).map((f, i) => f.block.reduce((n, v, k) => n + (v !== frames[i].block[k] ? 1 : 0), 0));
    const shadowPx = frames.map((f) => f.shadow);
    const moving = c.vx || c.vy;
    const nChanged = changed.filter((n) => n > 0).length;
    // airborne: the shadow leaves the 6-px ring as the ball rises (checked on the first frame only; see the strip)
    const shadowOk = c.vz ? shadowPx[0] > 0 : shadowPx.every((n) => n > 0);
    const pass = moving ? nChanged >= Math.ceil((NF - 1) * 0.6) && shadowOk : nChanged === 0 && shadowOk;
    if (!pass) fails++;
    report.cases.push({ ...c, pass, framesWithPatternChange: `${nChanged}/${NF - 1}`, changedPx: changed, shadowPx, z: frames.map((f) => f.z), v: frames.map((f) => f.v), owner: frames.map((f) => f.owner), png: rel(png) });
    console.log(`${c.name.padEnd(7)} ${pass ? 'PASS' : 'FAIL'} pattern changed ${nChanged}/${NF - 1} frames (px ${changed.join(' ')}), shadow px ${shadowPx.join(' ')}, z ${frames.map((f) => f.z).join(' ')}`);
  }
  report.console = cons;
  if (cons.length) console.log('console:', cons);
} finally {
  await browser.close();
  srv.close?.();
}
report.fails = fails;
fs.writeFileSync(path.join(out, 'u3-ball.json'), JSON.stringify(report, null, 1));
console.log(fails ? `FAIL (${fails})` : 'PASS', rel(path.join(out, 'u3-ball.json')));
process.exit(fails ? 1 : 0);
