#!/usr/bin/env node
// motion-critic.mjs — in-match motion metrics (B3/motion-perf-critic).
//
//   node tools/qa/motion-critic.mjs [--seed 7] [--ticks 3600] [--sub 1] [--param k=v ...]
//        [--out docs/tracking/rounds/B3/motion-perf-critic/motion-critic.json]
//
// Opens ?scene=match&cpu=1 (AI vs AI, the real match view src/game/view/match.js)
// in hold mode, steps the sim one tick at a time and renders --sub frames per
// tick (alpha k/sub, k=1..sub; sub 1 = one 60 Hz frame per tick, sub 2/3 ≈ a
// 120/180 Hz display) exactly through scene.render(), then reads the 22
// CharacterDraws (mv.draws) the characters pass draws. All positions are in
// DRAWN screen px, projected the way the characters pass does (x = SX·jx,
// y = SY·k·jy − SZ·jz + ankle depth pivot, k = rig.figureDepthScale).
// Measures:
//   skate      foot skating: for each stance (ankle within planted_m of that
//              figure's lowest ankle height, ≥ 3 frames, locomotion acts only)
//              the max drift of the drawn ankle from where it was planted (px),
//              bucketed by the figure's speed (m/s); skateKickClips: the same for
//              the planted foot of pass/shot clips (kicks on the run).
//   pops       per-frame jump of any drawn joint relative to the drawn root
//              (root motion removed), > popPx (default 3) px in one frame,
//              teleports (animator reset) excluded; listed with the act/clip
//              transition that caused them; split into frames where the
//              drawn facing step changed (a rotation, expected) and not (a pop).
//   flicker    drawn facing (yawStep) A→B→A within flickTicks (default 8)
//              ticks, plus facing changes per player-minute.
//   kick       on each sim 'kick' event: clip running, contact-key error (ms),
//              drawn boot (nearest toe/ankle) → drawn ball centre (px).
//   actClip    act → clip mapping right after each act edge, and acts whose
//              clip is wrong (e.g. a 'header' act drawn as locomotion).
//   idleSlide  frames in which a figure moves > 1.5 m/s while the animator
//              shows an action clip that is stationary (catch / throw-in /
//              celebrate excluded), i.e. gliding in a non-locomotion pose.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser, openScene } from './lib/harness.mjs';

const args = parseArgs();
if (args.help) { console.log(fs.readFileSync(new URL(import.meta.url)).toString().split('\n').slice(1, 34).join('\n')); process.exit(0); }
const seed = Number(args.seed ?? 7), ticks = Number(args.ticks ?? 3600), sub = Math.max(1, Number(args.sub ?? 1));
const outFile = path.resolve(ROOT, args.out || 'docs/tracking/rounds/B3/motion-perf-critic/motion-critic.json');
const extra = {};
for (const kv of [].concat(args.param || [])) { const [k, v] = String(kv).split('='); extra[k] = v ?? '1'; }
const popPx = Number(args.pop ?? 3), flickTicks = Number(args.flick ?? 8), plantedM = Number(args.planted ?? 0.02);

const server = await startServer();
const browser = await launchBrowser();
try {
  const { page, ok, error, console: cons } = await openScene(browser, server.url, { scene: 'match', cpu: '1', seed: String(seed), ...extra }, { hold: true, timeoutMs: 40000 });
  if (!ok) throw new Error(`scene failed: ${error} ${cons.join(' | ')}`);
  const res = await page.evaluate(async ({ ticks, sub, popPx, flickTicks, plantedM }) => {
    const S = window.__SU, M = S.match, mv = M.view, sc = S.scene, T = S.T;
    if (!mv) return { error: 'no match view' };
    const { SX, SY, SZ } = await import('/src/game/pitch.js');
    const { figurePivotPx } = await import('/src/engine/render/projection.js');
    const rig = T.anim.rig, DSC = rig.figureDepthScale, SYK = SY * DSC, PIV = rig.figureDepthPivot_m ?? 0;
    const MINHEAD = rig.figureDepthPivotMinHeadZ_m ?? 0;
    const AN_L = 12, AN_R = 15, TOE_L = 16, TOE_R = 17, HEAD = 3, NP = 18, N = 22;
    // drawn joint px of draw d (root-relative and absolute)
    const rel = new Float64Array(N * NP * 2), prevRel = new Float64Array(N * NP * 2);
    const pivotOf = (d) => {
      const J = d.joints;
      if (J[HEAD * 3 + 2] < MINHEAD) return 0;
      return figurePivotPx(J[AN_L * 3 + 1], J[AN_L * 3 + 2], J[AN_R * 3 + 1], J[AN_R * 3 + 2], DSC, PIV);
    };
    const project = (i, d) => {
      const J = d.joints, pv = pivotOf(d);
      for (let k = 0; k < NP; k++) { rel[(i * NP + k) * 2] = SX * J[k * 3]; rel[(i * NP + k) * 2 + 1] = SYK * J[k * 3 + 1] - SZ * J[k * 3 + 2] + pv; }
    };
    const LOCO = { idle: 1, run: 1, dribble: 1 };
    const STATIC_OK = { gk_catch: 1, throwin: 1, celeb_run: 1, celeb_kneeslide: 1, slide: 1, dive: 1, dive_R: 1, fall: 1, header: 1 };
    let evs = null;
    const step0 = M.sim.step;
    M.sim.step = function (...a) { evs = step0.apply(this, a); return evs; };
    const minAnk = new Float64Array(N).fill(9), stance = [];
    for (let i = 0; i < N; i++) stance.push([{ on: false, x0: 0, y0: 0, max: 0, n: 0, sp: 0 }, { on: false, x0: 0, y0: 0, max: 0, n: 0, sp: 0 }]);
    const stances = [];   // [speedBucket, drift, n, act]
    const pops = [], kicks = [], actClip = {}, flicks = { n: 0, changes: 0 };
    const yawHist = Array.from({ length: N }, () => []);   // [tick, step] changes
    const lastAct = M.state.players.map((p) => p.act), lastActT = M.state.players.map((p) => p.actT);
    const lastClip = new Array(N).fill(''), lastResets = { v: mv.stats.resets };
    const has = new Uint8Array(N);
    let idleSlide = 0, idleSlideEx = {}, frames = 0, warm = 30;
    const lastRoot = new Float64Array(N * 2), lastYaw = new Int8Array(N).fill(-1);
    for (let t = 0; t < ticks && M.state.phase !== 'end'; t++) {
      evs = null;
      S.loop.stepN(1);
      const st = M.state;
      // act edges (pre-render: the clip chosen for the edge is visible after the render)
      const edge = new Uint8Array(N);
      for (let i = 0; i < N; i++) { const p = st.players[i]; if (p.act !== lastAct[i] || p.actT + 1e-9 < lastActT[i]) edge[i] = 1; }
      for (let s = 1; s <= sub; s++) {
        const resets0 = mv.stats.resets;
        sc.render(s / sub, 0);
        frames++;
        const reset = mv.stats.resets !== resets0;
        for (let i = 0; i < N; i++) {
          const p = st.players[i], d = mv.draws[i], an = mv.animators[i];
          if (p.sentOff) { has[i] = 0; continue; }
          project(i, d);
          const clip = an.action || 'loco';
          const rx = d.rootPx[0], ry = d.rootPx[1];
          const jumped = has[i] && (Math.abs(rx - lastRoot[i * 2]) > 12 || Math.abs(ry - lastRoot[i * 2 + 1]) > 12);
          // pops: biggest root-relative joint jump this frame
          if (has[i] && !reset && !jumped && t > warm) {
            let worst = 0, wk = -1;
            for (let k = 0; k < NP; k++) {
              const o = (i * NP + k) * 2, dx = rel[o] - prevRel[o], dy = rel[o + 1] - prevRel[o + 1], m = Math.hypot(dx, dy);
              if (m > worst) { worst = m; wk = k; }
            }
            if (worst > popPx) pops.push({ tick: st.tick, sub: s, i, px: Math.round(worst * 10) / 10, joint: wk, facing: d.yawStep !== lastYaw[i], act: p.act, clip, prevClip: lastClip[i], speed: Math.round(mv.players[i].speed * 10) / 10 });
          }
          // foot skating (locomotion only, after warm-up)
          const J = d.joints, spd = mv.players[i].speed;
          for (let f = 0; f < 2; f++) {
            const ak = f ? AN_R : AN_L, z = J[ak * 3 + 2];
            if (z < minAnk[i]) minAnk[i] = z;
            const st2 = stance[i][f];
            const kickClip = clip === 'pass' || clip === 'shot';
            const planted = ((LOCO[p.act] === 1 && clip === 'loco') || kickClip) && z <= minAnk[i] + plantedM && !jumped && !reset;
            const ax = rx + rel[(i * NP + ak) * 2], ay = ry + rel[(i * NP + ak) * 2 + 1];
            if (planted) {
              if (st2.on && st2.kick !== kickClip) { st2.on = false; if (st2.n >= 3 * sub && t > warm) stances.push([st2.sp / st2.n, st2.max, st2.n, st2.kick ? 1 : 0]); }
              if (!st2.on) { st2.on = true; st2.kick = kickClip; st2.x0 = ax; st2.y0 = ay; st2.max = 0; st2.n = 0; st2.sp = 0; }
              const dr = Math.hypot(ax - st2.x0, ay - st2.y0);
              if (dr > st2.max) st2.max = dr;
              st2.n++; st2.sp += spd;
            } else if (st2.on) {
              st2.on = false;
              if (st2.n >= 3 * sub && t > warm) stances.push([st2.sp / st2.n, st2.max, st2.n, st2.kick ? 1 : 0]);
            }
          }
          // non-locomotion pose while gliding
          if (clip !== 'loco' && !STATIC_OK[clip] && spd > 1.5 && t > warm) { idleSlide++; idleSlideEx[clip + '/' + p.act] = (idleSlideEx[clip + '/' + p.act] || 0) + 1; }
          if (s === sub) {
            // facing changes (once per tick)
            const h = yawHist[i];
            if (!h.length || h[h.length - 1][1] !== d.yawStep) {
              if (h.length) flicks.changes++;
              h.push([st.tick, d.yawStep]);
              if (h.length >= 3) {
                const a3 = h[h.length - 3], b3 = h[h.length - 1];
                if (a3[1] === b3[1] && b3[0] - a3[0] <= flickTicks) { flicks.n++; (flicks.ex ||= []).length < 30 && flicks.ex.push({ i, ticks: [a3[0], h[h.length - 2][0], b3[0]], steps: [a3[1], h[h.length - 2][1], b3[1]], act: p.act, clip }); }
              }
              if (h.length > 4) h.shift();
            }
            if (edge[i]) { const e = (actClip[p.act] ||= {}); e[clip] = (e[clip] || 0) + 1; }
          }
          lastClip[i] = clip; lastYaw[i] = d.yawStep; lastRoot[i * 2] = rx; lastRoot[i * 2 + 1] = ry; has[i] = 1;
        }
        prevRel.set(rel);
        // kick contact: drawn boot → drawn ball, on the kick tick (last sub-frame = alpha 1)
        if (s === sub && evs) for (const e of evs) if (e.kind === 'kick') {
          const i = e.by, d = mv.draws[i], an = mv.animators[i], b = sc.view.ball;
          const bx = SX * b.x, by = SY * b.y - SZ * b.z;
          let best = 1e9;
          for (const k of (e.type === 'header' ? [HEAD] : [AN_L, AN_R, TOE_L, TOE_R])) {
            const jx = d.rootPx[0] + rel[(i * NP + k) * 2], jy = d.rootPx[1] + rel[(i * NP + k) * 2 + 1];
            best = Math.min(best, Math.hypot(jx - bx, jy - by));
          }
          let errMs = null;
          if (an.action) {
            const clip = an.state.action.clip, ev = clip.events;
            const kk = ev.contact ? ev.contact.frame : ev.release >= 0 ? ev.release : ev.headContact >= 0 ? ev.headContact : -1;
            if (kk >= 0) errMs = Math.round((an.actionTime - kk / clip.fps) * 1000);
          }
          kicks.push({ tick: e.t, by: i, type: e.type, clip: an.action || 'loco', fromAct: M.prev.players[i].act, errMs, bootBallPx: Math.round(best * 10) / 10, ballZ: Math.round(b.z * 100) / 100 });
        }
      }
      for (let i = 0; i < N; i++) { lastAct[i] = st.players[i].act; lastActT[i] = st.players[i].actT; }
    }
    M.sim.step = step0;
    return { tick: M.state.tick, score: M.state.score, frames, stances, pops, kicks, actClip, flicks, idleSlide, idleSlideEx, resets: mv.stats.resets, clipStarts: mv.stats.actions };
  }, { ticks, sub, popPx, flickTicks, plantedM });
  if (res.error) throw new Error(res.error);

  const q = (a, p) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))] * 100) / 100; };
  const buckets = [[0, 0.5], [0.5, 2], [2, 4], [4, 6], [6, 99]];
  const skate = buckets.map(([lo, hi]) => {
    const d = res.stances.filter((s) => !s[3] && s[0] >= lo && s[0] < hi).map((s) => s[1]);
    return { speed: `${lo}-${hi}`, stances: d.length, p50: q(d, 0.5), p95: q(d, 0.95), max: q(d, 1), over1px: d.filter((v) => v > 1).length, over2px: d.filter((v) => v > 2).length };
  });
  const skateKick = buckets.map(([lo, hi]) => {
    const d = res.stances.filter((s) => s[3] && s[0] >= lo && s[0] < hi).map((s) => s[1]);
    return { speed: `${lo}-${hi}`, stances: d.length, p50: q(d, 0.5), p95: q(d, 0.95), max: q(d, 1), over2px: d.filter((v) => v > 2).length };
  });
  const popBy = {};
  for (const p of res.pops) { const k = `${p.facing ? 'facing ' : ''}${p.prevClip}->${p.clip}`; (popBy[k] ||= { n: 0, max: 0 }); popBy[k].n++; popBy[k].max = Math.max(popBy[k].max, p.px); }
  const kickErr = res.kicks.filter((k) => k.errMs !== null).map((k) => Math.abs(k.errMs));
  const gap = res.kicks.filter((k) => k.type !== 'throwin' && k.type !== 'header' && k.fromAct !== 'hold' && k.fromAct !== 'throwin').map((k) => k.bootBallPx);
  const hgap = res.kicks.filter((k) => k.type === 'header').map((k) => k.bootBallPx);
  const kickClips = res.kicks.reduce((m, k) => { const key = `${k.type}:${k.clip}`; m[key] = (m[key] || 0) + 1; return m; }, {});
  const playerMin = (res.tick / 3600) * 22;
  const summary = {
    seed, sub, ticks: res.tick, frames: res.frames, score: res.score,
    skate, skateKickClips: skateKick,
    pops: { thresholdPx: popPx, count: res.pops.length, onFacingChange: res.pops.filter((p) => p.facing).length, noFacingChange: res.pops.filter((p) => !p.facing).length, perMin: Math.round(res.pops.length / (res.tick / 3600) * 10) / 10, byTransition: popBy, worstNoFacing: res.pops.filter((p) => !p.facing).sort((a, b) => b.px - a.px).slice(0, 12), worst: res.pops.slice().sort((a, b) => b.px - a.px).slice(0, 12) },
    flicker: { windowTicks: flickTicks, aba: res.flicks.n, facingChangesPerPlayerMin: Math.round(res.flicks.changes / playerMin * 10) / 10, examples: (res.flicks.ex || []).slice(0, 10) },
    kicks: { n: res.kicks.length, clips: kickClips, contactErrMs: { p50: q(kickErr, 0.5), p95: q(kickErr, 0.95), max: q(kickErr, 1) },
      bootBallPx: { n: gap.length, p50: q(gap, 0.5), p95: q(gap, 0.95), max: q(gap, 1), over4px: gap.filter((v) => v > 4).length },
      headBallPx: { n: hgap.length, p50: q(hgap, 0.5), max: q(hgap, 1) }, locoKicks: res.kicks.filter((k) => k.clip === 'loco').length },
    actClip: res.actClip, idleSlideFrames: res.idleSlide, idleSlideBy: res.idleSlideEx, resets: res.resets, clipStarts: res.clipStarts,
  };
  ensureDir(path.dirname(outFile));
  fs.writeFileSync(outFile, JSON.stringify({ summary, kicks: res.kicks, pops: res.pops.slice(0, 400) }, null, 1));
  console.log(JSON.stringify(summary, null, 1));
  console.log(`→ ${rel(outFile)}`);
} finally {
  await browser.close();
  server.close();
}
