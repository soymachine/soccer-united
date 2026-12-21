#!/usr/bin/env node
// u56-rstick-drill.mjs — U56 (D-U56-2/3) visual check: DRIBBLE PRACTICE (?go=drill) driven by a FAKE gamepad
// (navigator.getGamepads stub, standard mapping). Hold mode: per tick the left stick runs at goal and, 40 ticks
// into each rep (12 ticks), the right stick plays one gesture relative to the run (flick ahead / side / back, half circle,
// side-to-side, R3). Records which move started in each rep (expected vs got), and the low-res frames
// (<out>/frames/NNNN.rgba + .xy of the carrier) for tools/qa/u56-skill-video.py --drill.
//   node tools/qa/u56-rstick-drill.mjs [--out docs/tracking/rounds/scratch/u56-drill] [--frames]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser, openScene, readLowRes } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/scratch/u56-drill'));
const frames = !!args.frames, fdir = ensureDir(path.join(out, 'frames'));
if (frames) fs.rmSync(fdir, { recursive: true, force: true }), ensureDir(fdir);
const GEST = [
  { name: 'flick ahead', label: 'GOLPE ADELANTE', expect: 2 },
  { name: 'flick right', label: 'GOLPE AL LADO', expect: 1 },
  { name: 'flick back', label: 'GOLPE ATRAS', expect: 3 },
  { name: 'half circle', label: 'MEDIO GIRO', expect: 5 },
  { name: 'side-side', label: 'ZIG-ZAG', expect: 4 },
  { name: 'R3', label: 'PULSAR R3', expect: 4 },
];
const init = { fn: () => {
  const btns = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  window.__pad = { id: 'QA fake pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: btns, timestamp: 0 };
  navigator.getGamepads = () => [window.__pad, null, null, null];
  window.addEventListener('load', () => window.dispatchEvent(new Event('gamepadconnected')));
}, arg: null };
const server = await startServer(), browser = await launchBrowser();
const reps = [];
try {
  const { page, ok, error } = await openScene(browser, server.url, { go: 'drill', seed: '7' }, { hold: true, init, timeoutMs: 40000 });
  if (!ok) throw new Error(error);
  // the pad module listens once it is created (after load): announce the pad now; then kick off with A
  await page.evaluate(() => {
    window.dispatchEvent(new Event('gamepadconnected'));
    const S = window.__SU, st = S.game.match().state, P = window.__pad;
    for (let t = 0; t < 900 && st.phase !== 'play'; t++) { P.buttons[0].pressed = (t >> 3) & 1; S.loop.stepN(1); }
    P.buttons[0].pressed = false;
  });
  // page side: one rep per gesture, driven tick by tick from here (so each tick can be read back as a frame)
  await page.evaluate(() => {
    const S = window.__SU, P = window.__pad;
    window.__qa = {
      begin(g) {
        const pr = S.game.match(), st = pr.state, d = pr.drill;
        let guard = 0; const r0 = d.reps;
        while ((d.reps === r0 || !d.active) && guard++ < 600) { P.axes[0] = 0; P.axes[1] = 0; P.axes[2] = 0; P.axes[3] = 0; S.loop.stepN(1); }
        const i = st.ctrlOf[0], a = st.players[i].face, rel = (k) => a + k * Math.PI / 180;
        const seq = [];
        const fl = (k) => { const b = rel(k); return [[0.4, b], [0.8, b], [1, b], [0.4, b], [0, 0]]; };
        if (g === 0) seq.push(...fl(0)); if (g === 1) seq.push(...fl(90)); if (g === 2) seq.push(...fl(180));
        if (g === 3) for (let k = 0; k <= 9; k++) seq.push([1, rel(180 - k * 20)]);
        if (g === 4) seq.push([0.8, rel(90)], [1, rel(90)], [0.2, 0], [0.8, rel(-90)], [1, rel(-90)]);
        this.s = { g, i, a, seq, t: 0, got: -1, t0: -1, st, pr };
      },
      tick(render) {
        const q = this.s, st = q.st, k = q.t - 12;
        P.axes[0] = Math.cos(q.a); P.axes[1] = Math.sin(q.a); P.axes[2] = 0; P.axes[3] = 0; P.buttons[11].pressed = false;
        if (k >= 0 && k < q.seq.length) { const [m, b] = q.seq[k]; P.axes[2] = m * Math.cos(b); P.axes[3] = m * Math.sin(b); }
        if (q.g === 5 && (k === 0 || k === 1)) P.buttons[11].pressed = true;
        S.loop.stepN(1); if (render) S.scene.render(1, 0);
        const p = st.players[q.i];
        if (q.got < 0 && p.act === 'skill') { q.got = p.skill; q.t0 = q.t; }
        const dr = q.pr.mv.draws[q.i], c = q.pr.view.camPx;
        q.t++;
        if (q.g === 5 && k >= -1 && k < 10) (this.dbg ||= []).push([k, S.game.input.player(0, {}).skReq, p.act, st.ball.owner === q.i, +st.ball.z.toFixed(2), +p.skCd.toFixed(2), +p.spr.toFixed(2)]);
        return { done: (q.got >= 0 && q.t > q.t0 + 75) || q.t >= 200, got: q.got, t0: q.t0, dbg: this.dbg, xy: [dr.rootPx[0] - c[0], dr.rootPx[1] - c[1]], rs: [P.axes[2], P.axes[3]] };
      },
    };
  });
  for (let g = 0; g < GEST.length; g++) {
    await page.evaluate((g) => window.__qa.begin(g), g);
    let r;
    const dir = frames ? ensureDir(path.join(fdir, `${g}-${GEST[g].name.replace(/ /g, '_')}`)) : null;
    if (dir) for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f));
    for (let n = 0; ; n++) {
      r = await page.evaluate((f) => window.__qa.tick(f), frames);
      if (dir) {
        const nm = String(n).padStart(4, '0');
        fs.writeFileSync(path.join(dir, `${nm}.rgba`), await readLowRes(page));
        fs.writeFileSync(path.join(dir, `${nm}.xy`), JSON.stringify(r.xy));
        fs.writeFileSync(path.join(dir, `${nm}.rs`), JSON.stringify(r.rs));
      }
      if (r.done) break;
    }
    reps.push({ gesture: GEST[g].name, expect: GEST[g].expect, got: r.got & 7, mirror: !!(r.got & 8), startTick: r.t0, latencyTicks: r.t0 - 12 });
    console.log(GEST[g].name, '→', r.got & 7, r.got & 8 ? '(left)' : '', 'start', r.t0);
    if (args.debug && r.got < 0) console.log(JSON.stringify(r.dbg));
  }
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(reps, null, 1));
} finally { await browser.close(); await server.close(); }
const bad = reps.filter((r) => r.got !== r.expect);
console.log(bad.length ? `MISMATCH ${JSON.stringify(bad)}` : 'all gestures started the expected move');
