#!/usr/bin/env node
// motion-metrics.mjs — B2 motion critic: numbers behind the contact sheets
// (Node only, uses the real animator + clips + tuning; no browser).
//
//   node tools/qa/motion-metrics.mjs [--out docs/tracking/rounds/B2/motion/motion-metrics.json]
//
// Everything is measured in DRAWN screen px, i.e. the way the character pass
// projects joints: x = SX·dx, y = SY·k·dy − SZ·z + pivot (D-DF3; k = figureDepthScale,
// pivot = rig.figureDepthPivot_m ankle pivot, projection.js figurePivotPx), with
// the root snapped to integer px like the renderer. Ground truth (shadow,
// ball, sim contact) is drawn with the full SY. Sections:
//   slide     per locomotion speed and facing: worst drawn-ankle drift during a
//             stance (px) and the ground-truth drift (world px)
//   kick      shot/pass at the contact tick: 3-D boot→ball gap (world px) and the
//             DRAWN boot→drawn ball gap (screen px) per facing
//   fade      worst per-frame change of the drawn head/hands/feet caused by any
//             transition (loco→action, action→action interrupts, action end →
//             loco), px per 60 Hz frame and per anim frame (1/12 s)
//   overhead  per clip: max hand height above the head-top (rp) and in drawn
//             rows above the head's top row, per facing
//   dive      flight: max root height (m), lateral reach (m), airborne keys
//   lean      head row shift from the lean layer per facing at full accel
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir } from './lib/harness.mjs';
import { createClipLibrary, inRanges } from '../../src/engine/anim/clip.js';
import { createAnimator, alignKeyOf } from '../../src/engine/anim/animator.js';
import { J, NJ } from '../../src/engine/anim/skeleton.js';
import { SX, SY, SZ, setProfile } from '../../src/game/pitch.js';
import { figurePivotPx } from '../../src/engine/render/projection.js';

const args = parseArgs();
// U1: drawn-px metrics are specified at the LEGACY scale (D-U1-1); --profile default measures the game scale (×1.5 px).
setProfile(args.profile || 'legacy');
const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const T = { anim: read('data/tuning/anim.json'), gameplay: read('data/tuning/gameplay.json') };
const JSONS = Object.fromEntries(fs.readdirSync(path.join(ROOT, 'data/anim')).filter((f) => f.endsWith('.json') && !f.startsWith('_'))
  .map((f) => [f.slice(0, -5), read(`data/anim/${f}`)]));
const lib = createClipLibrary(JSONS);
const DT = 1 / 60, RP = 0.14;
const DSC = T.anim.rig.figureDepthScale, SYK = SY * DSC;
const PIV = process.env.MM_PIVOT != null ? +process.env.MM_PIVOT : (T.anim.rig.figureDepthPivot_m ?? 0);
const WP = new Float64Array(2);
/** The characters pass's depth-pivot offset (px) for the animator's current pose (figurePivotPx). */
function pivotOf(an, face) {
  const P = an.pose.P;
  if (P[J.head * 3 + 2] * RP < (T.anim.rig.figureDepthPivotMinHeadZ_m ?? 0)) return 0;   // lying: root pivot
  an.charToWorld(0, P[J.anL * 3 + 1], face, WP); const yL = WP[1];   // forward-only ankle offsets (no lateral bob)
  an.charToWorld(0, P[J.anR * 3 + 1], face, WP); const yR = WP[1];
  return figurePivotPx(yL, P[J.anL * 3 + 2] * RP, yR, P[J.anR * 3 + 2] * RP, DSC, PIV);
}
const HEAD_R = T.anim.rig.headRadius_rp;
const BALL_R = T.gameplay.ball.radius_m;
const FACES = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
const r2 = (v) => Math.round(v * 100) / 100;
const W = new Float64Array(2);

/** Drawn screen px (relative to the snapped root px) of char-frame point (x, y, z) rp. */
function drawn(an, x, y, z, face, out = [0, 0]) {
  an.charToWorld(x, y, face, W);
  out[0] = SX * W[0]; out[1] = SYK * W[1] - SZ * z * RP + pivotOf(an, face);   // same as the characters pass
  return out;
}
const jp = (an, j, face) => { const P = an.pose.P; return drawn(an, P[j * 3], P[j * 3 + 1], P[j * 3 + 2], face); };

// ---------------------------------------------------------------- slide
function slide(clipName, v, face, ticks = 900) {
  const an = createAnimator({ lib, T });
  const clip = lib.get(clipName);
  const c = Math.cos(face), s = Math.sin(face);
  let x = 30, y = 50, scr = 0, wld = 0, n = 0;
  const st = [null, null];
  for (let i = 0; i < ticks; i++) {
    x += v * DT * c; y += v * DT * s;
    const rx = Math.round(SX * x), ry = Math.round(SY * y);
    an.update(DT, { speed: v, face, x: rx / SX, y: ry / SY });
    // stance = the dominant clip's footDown keys at the shared phase
    const k = Math.floor(an.state.phase * clip.nKeys + 1e-6) % clip.nKeys;
    for (let sd = 0; sd < 2; sd++) {
      const a = sd ? J.anR : J.anL, P = an.pose.P;
      an.charToWorld(P[a * 3], P[a * 3 + 1], face, W);
      const gx = rx / SX + W[0], gy = ry / SY + W[1];
      const d = drawn(an, P[a * 3], P[a * 3 + 1], P[a * 3 + 2], face);
      const sx = rx + d[0], sy = ry + d[1];
      if (i > 90 && inRanges(clip.events.footDown[sd], k)) {
        if (!st[sd]) { st[sd] = [gx, gy, sx, sy]; n++; }
        wld = Math.max(wld, Math.hypot((gx - st[sd][0]) * SX, (gy - st[sd][1]) * SY));
        scr = Math.max(scr, Math.hypot(sx - st[sd][2], sy - st[sd][3]));
      } else st[sd] = null;
    }
  }
  return { screenPx: r2(scr), worldPx: r2(wld), stances: n };
}

// ---------------------------------------------------------------- kick
function kick(clipName, f, fwd = 0.42, side = null, lead = 0.25) {
  const face = f * Math.PI / 4;
  const an = createAnimator({ lib, T });
  const cl = lib.get(clipName), sd = cl.events.contact.foot;
  const c = Math.cos(face), s = Math.sin(face);
  const x = 20, y = 40;
  for (let i = 0; i < 20; i++) an.update(DT, { speed: 0, face, x, y });
  if (side === null) side = (sd ? 1 : -1) * 0.12;      // same placement as the anim scene
  const ball = { x: x + c * fwd - s * side, y: y + s * fwd + c * side, z: 0 };
  an.play(clipName, { contactIn_s: lead });
  for (let i = 0; i < Math.round(lead / DT); i++) an.update(DT, { speed: 0, face, x, y, ball });
  const P = an.pose.P, a = sd ? J.anR : J.anL, t = sd ? J.toeR : J.toeL, u = an.tuning.contactAlong;
  const bx = P[a * 3] + (P[t * 3] - P[a * 3]) * u, by = P[a * 3 + 1] + (P[t * 3 + 1] - P[a * 3 + 1]) * u, bz = P[a * 3 + 2] + (P[t * 3 + 2] - P[a * 3 + 2]) * u;
  an.charToWorld(bx, by, face, W);
  const gap3 = Math.hypot(x + W[0] - ball.x, y + W[1] - ball.y, bz * RP - BALL_R) - (BALL_R + T.anim.rig.bootRadius_rp * RP);
  // drawn: boot centre via figureDepthScale; ball centre at true ground (SY), raised by its radius
  const bd = drawn(an, bx, by, bz, face);
  const balld = [SX * (ball.x - x), SY * (ball.y - y) - SZ * BALL_R];
  return { gap3dPx: r2(Math.abs(gap3) * SX), drawnCentrePx: r2(Math.hypot(bd[0] - balld[0], bd[1] - balld[1])),
    drawnDy: r2(bd[1] - balld[1]), key: r2(an.actionTime * cl.fps) };
}

// ---------------------------------------------------------------- fades
const TRACK = [J.head, J.haL, J.haR, J.anL, J.anR];
/** Track drawn points of an animator over a scripted sequence; return the worst per-60Hz-frame and per-anim-frame jump. */
function track(script, face = Math.PI / 2, n = 200) {
  const an = createAnimator({ lib, T });
  const hist = [];
  for (let i = 0; i < n; i++) {
    const inp = script(i, an) || {};
    an.update(DT, { face, x: 30, y: 50, ...inp });
    hist.push(TRACK.map((j) => jp(an, j, face)));
  }
  return hist;
}
function worstJump(hist, from, to, step) {
  let w = 0, at = -1;
  for (let i = Math.max(from, step); i < Math.min(to, hist.length); i++) {
    for (let q = 0; q < TRACK.length; q++) {
      const d = Math.hypot(hist[i][q][0] - hist[i - step][q][0], hist[i][q][1] - hist[i - step][q][1]);
      if (d > w) { w = d; at = i; }
    }
  }
  return { px: r2(w), at };
}
/** Same sequence played with fade:false (hard cut) → jump attributable to the transition = faded − natural motion is hard to split; report both. */
function fadeCase(label, script, window, face) {
  const h = track(script, face);
  return { label, perFrame: worstJump(h, window[0], window[1], 1), perAnimFrame: worstJump(h, window[0], window[1], 5) };
}

// ---------------------------------------------------------------- overhead
function overhead(name) {
  const out = { clip: name, maxHandAboveHeadTop_rp: -99, key: -1, rowsAbove: {} };
  const c = lib.get(name);
  for (let f = 0; f < 8; f++) {
    const face = f * Math.PI / 4;
    const an = createAnimator({ lib, T });
    an.update(DT, { face });
    an.play(name, { fade: false });
    let best = -99;
    const steps = c.mode === 'time' ? Math.round(c.duration_s * 60) - 1 : 120;
    for (let i = 0; i < steps; i++) {
      an.update(DT, { face, speed: c.mode === 'phase' && c.cycleLength_m ? 4 : 0 });
      const P = an.pose.P;
      const headTop = P[J.head * 3 + 2] + HEAD_R;
      const hz = Math.max(P[J.haL * 3 + 2], P[J.haR * 3 + 2]);
      if (f === 0 && hz - headTop > out.maxHandAboveHeadTop_rp) { out.maxHandAboveHeadTop_rp = r2(hz - headTop); out.key = r2(an.actionTime * c.fps); }
      // drawn rows: head top row vs highest hand row (smaller y = higher)
      const ht = drawn(an, P[J.head * 3], P[J.head * 3 + 1], P[J.head * 3 + 2] + HEAD_R, face)[1];
      const hl = jp(an, J.haL, face)[1], hr = jp(an, J.haR, face)[1];
      best = Math.max(best, ht - Math.min(hl, hr));
    }
    out.rowsAbove[FACES[f]] = r2(best);
  }
  return out;
}

// ---------------------------------------------------------------- dive
function dive(name) {
  const c = lib.get(name);
  let zMax = 0, lat = 0, latKey = 0;
  const an = createAnimator({ lib, T });
  an.update(DT, { face: 0 });
  an.play(name, { fade: false });
  const zs = [];
  for (let i = 0; i < Math.round(c.duration_s * 60) - 1; i++) {
    an.update(DT, { face: 0, x: 0, y: 0 });
    const P = an.pose.P;
    zs.push(P[J.pelvis * 3 + 2] * RP);
    zMax = Math.max(zMax, P[J.pelvis * 3 + 2] * RP);
    const far = Math.max(Math.abs(P[J.haL * 3]), Math.abs(P[J.haR * 3])) * RP;
    if (far > lat) { lat = far; latKey = an.actionTime * c.fps; }
  }
  return { maxPelvisZ_m: r2(zMax), restPelvisZ_m: r2(5 * RP), maxHandLateral_m: r2(lat), atKey: r2(latKey),
    endPelvisZ_m: r2(zs[zs.length - 1]) };
}

// ---------------------------------------------------------------- lean
function lean(f) {
  const face = f * Math.PI / 4;
  const run = (accel) => {
    const an = createAnimator({ lib, T });
    let top = 1e9;
    for (let i = 0; i < 120; i++) { an.update(DT, { speed: 6, face, accel }); if (i > 60) top = Math.min(top, jp(an, J.head, face)[1]); }
    return top;
  };
  return r2(run(28) - run(0));
}

// ---------------------------------------------------------------- run
const R = { slide: {}, kick: {}, fade: [], overhead: [], dive: {}, lean: {} };
for (const [clip, speeds] of [['jog', [1.0, 1.5, 2.3]], ['run', [3, 4.5]], ['sprint', [6, 7.5]]]) {
  R.slide[clip] = {};
  for (const v of speeds) {
    R.slide[clip][v] = {};
    for (let f = 0; f < 8; f++) R.slide[clip][v][FACES[f]] = slide(clip, v, f * Math.PI / 4);
  }
}
for (const clip of ['shot', 'pass']) {
  R.kick[clip] = {};
  for (let f = 0; f < 8; f++) R.kick[clip][FACES[f]] = kick(clip, f);
}
const S = Math.PI / 2;
const actions = lib.names().filter((n) => !['idle', 'jog', 'run', 'sprint'].includes(n));
// loco → action → end, at run speed and at rest, facing S (the most depth-compressed view) and E
// Segments: start = the 12 frames after play() (fade in), interior = the rest of the clip,
// end = the 12 frames after the clip ends (fade back to loco). Stepped keys make
// interior jumps by design; a transition is a POP when it beats the interior.
R.segments = [];
for (const face of [S, 0]) for (const sp of [0, 6]) for (const a of actions) {
  const c = lib.get(a);
  if (c.mode === 'phase') continue;
  const endT = 60 + Math.ceil(c.duration_s * 60);
  const h = track((i, an) => { if (i === 60) an.play(a); return { speed: i < 60 ? sp : 0 }; }, face, endT + 40);
  const seg = (f0, f1) => ({ f: worstJump(h, f0, f1, 1).px, a: worstJump(h, f0, f1, 5).px });
  R.segments.push({ label: `${sp}m/s→${a} ${face ? 'S' : 'E'}`, start: seg(60, 73), interior: seg(73, endT), end: seg(endT, endT + 13) });
}
// interrupts: shot cut by slide / fall mid-windup; dive end → run
R.fade.push(fadeCase('shot→slide@+0.15s S', (i, an) => { if (i === 60) an.play('shot'); if (i === 69) an.play('slide'); return { speed: 0 }; }, [60, 200], S));
R.fade.push(fadeCase('slide→fall@+0.3s S', (i, an) => { if (i === 60) an.play('slide'); if (i === 78) an.play('fall'); return { speed: 0 }; }, [60, 200], S));
R.fade.push(fadeCase('dive→stop (lying→idle) S', (i, an) => { if (i === 60) an.play('dive'); if (i === 120) an.stop(); return { speed: 0 }; }, [100, 200], S));
// reference: the natural motion of a 6 m/s run (no transition) for scale
R.fade.push(fadeCase('reference: run 6 m/s, no transition, S', () => ({ speed: 6 }), [60, 200], S));
R.fade.push(fadeCase('reference: run 6 m/s, no transition, E', () => ({ speed: 6 }), [60, 200], 0));
for (const n of lib.names()) R.overhead.push(overhead(n));
R.dive.dive = dive('dive'); R.dive.header = dive('header');
for (let f = 0; f < 8; f++) R.lean[FACES[f]] = lean(f);

const out = path.resolve(ROOT, args.out || 'docs/tracking/rounds/B2/motion/motion-metrics.json');
ensureDir(path.dirname(out));
fs.writeFileSync(out, JSON.stringify(R, null, 1));

// ---- console summary
const mx = (o) => Math.max(...Object.values(o).map((v) => v.screenPx));
for (const [c, sp] of Object.entries(R.slide)) for (const [v, f] of Object.entries(sp))
  console.log(`slide ${c} ${v} m/s: drawn worst ${mx(f)} px  (${Object.entries(f).map(([k, x]) => `${k} ${x.screenPx}/${x.worldPx}`).join(', ')})`);
for (const [c, f] of Object.entries(R.kick)) console.log(`kick ${c}: ${Object.entries(f).map(([k, x]) => `${k} 3d ${x.gap3dPx} drawn ${x.drawnCentrePx} dy ${x.drawnDy}`).join(' | ')}`);
for (const g of R.segments) console.log(`seg ${g.label}: start ${g.start.f}/${g.start.a}  interior ${g.interior.f}/${g.interior.a}  end ${g.end.f}/${g.end.a}${g.end.f > g.interior.f || g.start.f > g.interior.f ? '  <-- transition > interior' : ''}`);
const fs2 = [...R.fade].sort((a, b) => b.perFrame.px - a.perFrame.px);
for (const f of fs2.slice(0, 12)) console.log(`fade ${f.label}: ${f.perFrame.px} px/frame @${f.perFrame.at}, ${f.perAnimFrame.px} px/animframe`);
for (const f of R.fade.filter((f) => f.label.startsWith('reference') || f.label.includes('dive→stop') || f.label.includes('shot→'))) console.log(`fade ${f.label}: ${f.perFrame.px} / ${f.perAnimFrame.px}`);
for (const o of R.overhead) console.log(`overhead ${o.clip}: hand−headTop ${o.maxHandAboveHeadTop_rp} rp @k${o.key}; rows above head ${JSON.stringify(o.rowsAbove)}`);
console.log('dive', JSON.stringify(R.dive));
console.log('lean head shift (px, +down)', JSON.stringify(R.lean));
