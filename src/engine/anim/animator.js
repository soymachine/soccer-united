// animator.js — per-character animation runtime (SYNTHESIS §4.7, DESIGN.md §5
// "Runtime rules for S4b"). Presentation only: it reads sim-derived inputs
// (speed, facing, ball) and writes a pose; the sim never reads it.
//
// Layers, evaluated every update (render frame):
//   1. BASE   locomotion (phase-driven idle/jog/run/sprint blended by speed,
//             one shared phase advanced by distance / blended cycleLength) OR
//             an action clip (time-driven one-shot: kicks, header, slide, fall,
//             keeper, throw-in, celebrations). Clip keys are stepped (`stepped`,
//             phase/time quantized to keys at animFps) — the pixel-stable look.
//   2. FADE   crossfade from a snapshot of the previous output (per-component
//             Euler blend, D-S4b-1: overhead arms keyed past 180° must not
//             swing through the back as a shortest-arc slerp would). The fade
//             weight is rate-limited so no joint moves more than
//             maxJointDeltaPerFrame (30°) per update because of the fade itself
//             ("no pops"; Σ|ΔEuler| bounds the rotation angle).
//   3. PROC   procedural additive layers on the Euler pose: acceleration lean
//             (≤ leanMax 12°, scaled down for N/S facings where trunk pitch
//             goes through the oblique y-shear — B1 motion-critic note / D-MC1),
//             head look-at (yaw ±60°, replaces the clip head yaw → also hides
//             the idle head-yaw twitch).
//   4. FK     skeleton.fk (armReach D-DF4, height class).
//   5. IK     ik.js on joint positions: foot plant (locomotion below
//             footPlantMaxSpeed 2.4 m/s for the whole footDown range; at run /
//             sprint speeds the first runPlantKeys keys of each footDown range,
//             B2-fix-anim / D-FA2), ball contact on kicks (contact key → kick
//             foot on the ball), keeper hands on the ball around catch/apex,
//             explicit ikTargets.
//
// Per-clip extensions (clip.js, D-FA1): fadeIn_s / fadeOut_s override the
// crossfade into / out of a clip; armReach_rp is a rig-limit exception (the
// throw-in's hands clear the head), blended with the fade weight;
// events.hold keys put the ball between the hands (heldBall()).
//
//   const lib = createClipLibrary(jsons)            // clip.js
//   const an = createAnimator({ lib, T });          // T.anim (+ T.gameplay.ball for the ball radius)
//   an.play('shot', { contactIn_s: 0.3 });           // contact key lands exactly 0.3 s from now
//   an.update(dt, { speed, face, x, y, ball, lookAt, hold, accel, heightClass, ikTargets });
//   cv.pose(draw, { x, y, face, pose: an.pose });    // game/view/characters.js
//   if (an.heldBall(off)) ball.x = x + off[0], …     // ball in the hands (throw-in, keeper catch)
//
// Inputs (update): speed m/s (ground speed), face rad (the facing the figure is
// RENDERED with — quantized, so world-locked feet stay put on screen), x/y m
// (the character's ground point, ideally the snapped render root), ball
// { x, y, z (lowest point) } world m, lookAt [x,y,z] world m, hold (windupHold:
// fire held), accel m/s² along the facing (derived from speed if omitted),
// ikTargets { footL, footR, handL, handR: [x,y,z] world m }, dt (used when the
// dt argument is undefined: hot callers keep it in a reused input object).
// Allocation-free per update after creation.

import { createRig, createPose, fk, NJ, J } from './skeleton.js';
import { sampleClipK, SAMPLE_KEY, eulerDist, inRanges } from './clip.js';

/** |(x, y, z)| without Math.hypot (which allocates its rest arguments in V8). */
function len3(x, y, z) { return Math.sqrt(x * x + y * y + z * z); }
import { createStature } from './skeleton-v2.js';
import { solveLeg, solveArm, LEG, ARM, IK_MISS } from './ik.js';

const D2R = Math.PI / 180;
const PALM_RP = 1.3;   // U70: held ball centre past the wrists, along the forearms
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Default tuning (data/tuning/anim.json keys win). */
const DEF = {
  animFps: 12, stepped: true,
  blend: [['idle', 0], ['jog', 1.2], ['run', 4.5], ['sprint', 7.5]],
  idleSmooth: true, blendAccel_mps2: 30,
  crossfade_s: 0.1, maxJointDeltaPerFrame_deg: 30,
  leanMax_deg: 12, leanPerAccel_deg: 0.6, leanTau_s: 0.1, leanFacingNS: 0.3,
  lookAtYaw_deg: 60, lookAtRate_dps: 360,
  footPlant: true, footPlantMaxSpeed_mps: 2.4, plantRelease_s: 0.06, plantMaxStretch_rp: 5, plantIdleSpeed_mps: 0.25,
  runPlantKeys: 0, runPlantMaxSpeed_mps: 99,
  kickWindow_keys: 1.5, handsWindow_keys: 2, kickRateMax: 2.5,
  ballRadius_m: 0.11, bootRadius_rp: 0.6, contactAlong: 0.55,
};

/** Read the animator tuning out of T.anim (data/tuning/anim.json). */
export function animTuning(T) {
  const A = T?.anim || {}, L = A.locomotion || {}, B = A.blend || {}, P = A.procedural || {}, K = A.ik || {}, R = A.rig || {};
  const cf = B.crossfade_s;
  return {
    ...DEF,
    animFps: A.animFps_hz ?? DEF.animFps,
    stepped: A.stepped ?? DEF.stepped,
    blend: L.blend_mps || DEF.blend,
    idleSmooth: L.idleSmooth ?? DEF.idleSmooth,
    blendAccel_mps2: L.blendAccel_mps2 ?? DEF.blendAccel_mps2,
    cycles: { jog: L.cycleJog_m, run: L.cycleRun_m, sprint: L.cycleSprint_m },
    crossfade_s: Array.isArray(cf) ? (cf[0] + cf[1]) / 2 : (cf ?? DEF.crossfade_s),
    maxJointDeltaPerFrame_deg: B.maxJointDeltaPerFrame_deg ?? DEF.maxJointDeltaPerFrame_deg,
    leanMax_deg: P.leanMax_deg ?? DEF.leanMax_deg,
    leanPerAccel_deg: P.leanPerAccel_deg ?? DEF.leanPerAccel_deg,
    leanTau_s: P.leanTau_s ?? DEF.leanTau_s,
    leanFacingNS: P.leanFacingNS ?? DEF.leanFacingNS,
    lookAtYaw_deg: P.lookAtYaw_deg ?? DEF.lookAtYaw_deg,
    lookAtRate_dps: P.lookAtRate_dps ?? DEF.lookAtRate_dps,
    footPlant: K.footPlant ?? DEF.footPlant,
    footPlantMaxSpeed_mps: K.footPlantMaxSpeed_mps ?? DEF.footPlantMaxSpeed_mps,
    plantRelease_s: K.plantRelease_s ?? DEF.plantRelease_s,
    plantMaxStretch_rp: K.plantMaxStretch_rp ?? DEF.plantMaxStretch_rp,
    plantIdleSpeed_mps: K.plantIdleSpeed_mps ?? DEF.plantIdleSpeed_mps,
    runPlantKeys: K.runPlantKeys ?? DEF.runPlantKeys,
    runPlantMaxSpeed_mps: K.runPlantMaxSpeed_mps ?? DEF.runPlantMaxSpeed_mps,
    kickWindow_keys: K.kickWindow_keys ?? DEF.kickWindow_keys,
    handsWindow_keys: K.handsWindow_keys ?? DEF.handsWindow_keys,
    kickRateMax: K.kickRateMax ?? DEF.kickRateMax,
    ballRadius_m: T?.gameplay?.ball?.radius_m ?? K.ballRadius_m ?? DEF.ballRadius_m,
    bootRadius_rp: R.bootRadius_rp ?? DEF.bootRadius_rp,
    contactAlong: K.contactAlong ?? DEF.contactAlong,
  };
}

/** The clip key a one-shot aligns to the sim event tick (contact, header, catch, release). */
export function alignKeyOf(clip) {
  const e = clip.events;
  if (e.contact) return e.contact.frame;
  if (e.headContact >= 0) return e.headContact;
  if (e.catch >= 0) return e.catch;
  if (e.release >= 0) return e.release;
  return -1;
}

/** Celebration choice from a seed (§4.7: random from the seed, deterministic per goal). */
export function pickCelebration(seed) {
  let h = (seed >>> 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h ^= h >>> 13;
  return (h & 1) ? 'celeb_kneeslide' : 'celeb_run';
}

/**
 * Create one character's animator.
 * opts: { lib (clip library), T (tuning: T.anim, T.gameplay), rig? (createRig), blend? (override the
 * locomotion set, e.g. a keeper), tuning? (partial overrides of animTuning),
 * figure? { scale (PLAYER_SCALE), stature, shrug (body-v2.json skeleton.stature / shrugUp_rp) }: how the figure is DRAWN, so a held
 * ball is put in the drawn hands and the keeper's hands go to the drawn ball (U70) }
 */
export function createAnimator({ lib, T, rig = null, blend = null, tuning = null, figure = null } = {}) {
  const figScale = figure?.scale > 0 ? figure.scale : 1, statureOf = createStature(figure?.stature), armK = +figure?.stature?.arm || 1, shrug = +figure?.shrug || 0;
  const C = { ...animTuning(T), ...(tuning || {}) };
  if (blend) C.blend = blend;
  // Own copy of the rig: armExtra is switched per clip (armReach_rp exception).
  rig = rig ? { ...rig } : createRig(T.anim);
  const RP = rig.rpMetres, armBase = rig.armExtra, armClipAdd = rig.armClipAdd || 0, ankleRestZ = rig.rest[J.anL * 3 + 2];

  const loco = C.blend.map(([name, v]) => ({ name, v, clip: lib.get(name), w: 0 })).filter((l) => l.clip);
  if (!loco.length) throw new Error('animator: no locomotion clips');
  const cycleOf = (l) => C.cycles[l.name] || l.clip.cycleLength_m || 0;
  for (const l of loco) { l.cyc = cycleOf(l); l.stance = stanceIndex(l.clip); }   // resolved once (no per-update closures/iterators)
  const idleLoco = loco.find((l) => !l.cyc) || null;
  const NL = loco.length;

  // ---- buffers
  const pose = createPose();
  const rot = new Float32Array(NJ * 3), root = new Float32Array(3);
  const base = new Float32Array(NJ * 3);              // base layer output (after fade, before procedural layers)
  const qa = new Float32Array(NJ * 3), qb = new Float32Array(NJ * 3), ra = new Float32Array(3), rb = new Float32Array(3);
  const snapRot = new Float32Array(NJ * 3), snapR = new Float32Array(3);
  const W = new Float32Array(8);                       // scratch: world ↔ char conversions, ball centre

  // ---- state
  const S = {
    phase: 0, idlePhase: 0,
    action: null,                 // { clip, t, rate, tAlign, holdEnd, released }
    fade: 1, fadeDur: C.crossfade_s, fading: false, reachFrom: armBase,
    lean: 0, lookYaw: 0, prevSpeed: 0, blendSpeed: 0,
    plant: [{ on: false, w: 0, x: 0, y: 0, z: 0, rel: 0, stand: false, fc: 9.5, fs: 9.5 }, { on: false, w: 0, x: 0, y: 0, z: 0, rel: 0, stand: false, fc: 9.5, fs: 9.5 }],
    lastFace: 0, hasOutput: false, lookW: 0,
    // QA/debug: what the IK did this update
    ik: { plant: [0, 0], kick: 0, kickMiss: 0, hands: 0 },
  };

  /** Start a crossfade from the current output, lasting dur s (0 = blend.crossfade_s). */
  function startFade(dur) {
    S.fadeDur = dur > 0 ? dur : C.crossfade_s;
    S.reachFrom = rig.armExtra;
    if (!S.hasOutput) { S.fade = 1; S.fading = false; return; }
    snapRot.set(base); snapR.set(root);
    S.fade = 0; S.fading = true;
  }
  /** armReach of the current base layer (clip exception or the rig default). */
  // clip exceptions were solved against the B2 rig; clipAdd_rp re-aims them after a
  // rig change (B3/sprite-refit: head z +0.275 rp keeps the throw-in hands above the head)
  const reachOf = (a) => (a && a.clip.armReach_rp >= 0 ? a.clip.armReach_rp + armClipAdd : armBase);

  /**
   * Play an action clip. opts: { contactIn_s (align the contact/align key to
   * this many seconds from now), rate (playback rate, default 1), holdEnd
   * (stay on the last key until stop()), fade (bool, default true), at (start time s),
   * holdAt_s (U4: clip time where the action waits until release() — a fouled player stays
   * on the ground until the sim's down time is nearly over, then plays the get-up) }.
   * Returns false if the clip is unknown.
   */
  function play(name, opts = {}) {
    const clip = lib.get(name);
    if (!clip) return false;
    const a = { clip, t: opts.at ?? 0, rate: opts.rate ?? 1, tAlign: -1, warp: 1, holdEnd: !!opts.holdEnd, released: false, holdAt: opts.holdAt_s ?? -1 };
    const ak = alignKeyOf(clip);
    if (ak >= 0 && opts.contactIn_s !== undefined) alignTo(a, ak / clip.fps, opts.contactIn_s);
    if (clip.mode === 'phase' && clip.cycleLength_m) a.t = 0;
    if (opts.fade !== false) startFade(clip.fadeIn_s);
    else S.reachFrom = reachOf(a);
    S.action = a;
    return true;
  }

  /** Re-time an action so clip time tAlign is reached `inS` seconds from now (kick contact alignment). */
  function alignTo(a, tAlign, inS) {
    a.tAlign = tAlign;
    const rem = tAlign - a.t;
    if (inS <= 0) { a.t = tAlign; a.warp = 1; return; }
    if (rem <= 0) { a.warp = 1; return; }
    if (inS >= rem) { a.t = tAlign - inS; a.warp = 1; return; }      // start later (t < 0 holds key 0)
    a.warp = Math.min(C.kickRateMax, rem / inS);                    // compress the windup
    a.t = tAlign - a.warp * inS;
  }

  /** Fire released during windupHold: the contact key lands `contactIn_s` from now. */
  function release(contactIn_s) {
    const a = S.action;
    if (!a) return;
    a.released = true;
    const ak = alignKeyOf(a.clip);
    if (ak >= 0 && contactIn_s !== undefined) alignTo(a, ak / a.clip.fps, contactIn_s);
  }

  /** U72: the contact of the running action is now: jump to its align key (the clip was started for an estimated tick). */
  function alignNow() { const a = S.action, k = a ? alignKeyOf(a.clip) : -1; if (k >= 0) { a.t = k / a.clip.fps; a.warp = 1; } }

  /** U4: make the running action wait at clip time t_s until release() (no-op without an action). */
  function holdAt(t_s) { const a = S.action; if (a) { a.holdAt = t_s; a.released = false; } }

  /** U4: change the running action's playback rate (the get-up keys fitted to the sim's getup time). */
  function setRate(r) { const a = S.action; if (a && r > 0) a.rate = r; }

  /** Stop the action and crossfade back to locomotion. */
  function stop() { if (S.action) { const c = S.action.clip; S.action = null; startFade(c.fadeOut_s); } }

  // ---- helpers
  /**
   * Locomotion weights from speed: piecewise linear between the blend knots.
   * Reads S.blendSpeed itself (no argument): a double passed to this
   * non-inlined function was boxed on every update (12 B in Chrome, B3/match-view).
   */
  function locoWeights() {
    const speed = S.blendSpeed;
    for (let i = 0; i < NL; i++) loco[i].w = 0;
    if (speed <= loco[0].v) { loco[0].w = 1; return; }
    for (let i = 1; i < loco.length; i++) {
      if (speed <= loco[i].v) { const u = (speed - loco[i - 1].v) / (loco[i].v - loco[i - 1].v); loco[i - 1].w = 1 - u; loco[i].w = u; return; }
    }
    loco[loco.length - 1].w = 1;
  }
  const stepKey = (k) => (C.stepped ? Math.floor(k + 1e-6) : k);
  /**
   * Stance index per loco clip, side and key: how many keys key k is into its
   * footDown stance (0 = the landing key, −1 = swing). Cyclic: sprint's
   * [[7,7],[0,0]] is one stance (k7 → 0, k0 → 1). Used by the run-speed plant.
   */
  function stanceIndex(c) {
    const n = c.nKeys;
    return c.events.footDown.map((ranges) => {
      const out = new Int8Array(n).fill(-1);
      for (let k = 0; k < n; k++) if (inRanges(ranges, k)) {
        let i = 0;
        while (i < n - 1 && inRanges(ranges, (k - i - 1 + n) % n)) i++;
        out[k] = i;
      }
      return out;
    });
  }

  /** Sample the blended locomotion into qa/ra. */
  function sampleLoco() {
    let first = true, acc = 0;
    for (let i = 0; i < NL; i++) {
      const l = loco[i];
      if (l.w <= 0) continue;
      const c = l.clip, byTime = !l.cyc;
      const ph = byTime ? S.idlePhase : S.phase;
      const smooth = byTime && C.idleSmooth;
      const key = smooth ? ph * c.nKeys : stepKey(ph * c.nKeys);
      SAMPLE_KEY[0] = key;
      if (first) { sampleClipK(c, qa, ra); acc = l.w; first = false; continue; }
      sampleClipK(c, qb, rb);
      const t = l.w / (acc + l.w);
      for (let i = 0; i < NJ * 3; i++) qa[i] += (qb[i] - qa[i]) * t;
      for (let i = 0; i < 3; i++) ra[i] += (rb[i] - ra[i]) * t;
      acc += l.w;
    }
  }

  /** The locomotion clip whose footDown events drive the full-stance foot plant (the jog, else the first loco clip with a cycle). */
  const plantClip = (loco.find((l) => l.name === 'jog') || loco.find((l) => cycleOf(l)) || loco[0]).clip;
  const plantLoco = loco.find((l) => l.clip === plantClip);
  /** The heaviest-weighted cycle clip of the current blend (run-speed plant events). */
  function domLoco() {
    let best = plantLoco, wb = 0;
    for (let i = 0; i < NL; i++) { const l = loco[i]; if (l.cyc && l.w >= wb && l.w > 0) { wb = l.w; best = l; } }
    return best;
  }

  // Per-update scalars live in a Float64Array, and the IK helpers take their
  // arguments through buffers: a double passed to (or returned from) a call
  // V8 does not inline is boxed on the heap (D-ORC-5: 8 B/frame budget).
  // FR = [face, px, py, cos(face), sin(face), weight]; TG = solver target block.
  const FR = new Float64Array(6), TG = new Float64Array(4);
  /** In place: out[o], out[o+1] = a world offset (m) → char frame (rp) for the frame's facing. */
  function w2c(out, o) {
    const c = FR[3], s = FR[4], dX = out[o], dY = out[o + 1];
    out[o] = (-s * dX + c * dY) / RP; out[o + 1] = (c * dX + s * dY) / RP;
  }

  /** World offset (m) → char frame (rp) for facing f; self-inverse map (skeleton.toWorld). QA helper. */
  function worldToChar(dX, dY, face, out, o = 0) {
    const c = Math.cos(face), s = Math.sin(face);
    out[o] = (-s * dX + c * dY) / RP; out[o + 1] = (c * dX + s * dY) / RP;
    return out;
  }
  function charToWorld(x, y, face, out, o = 0) {
    const c = Math.cos(face), s = Math.sin(face);
    out[o] = (-s * x + c * y) * RP; out[o + 1] = (c * x + s * y) * RP;
    return out;
  }

  // ---- update
  function update(dtArg, inp = {}) {
    // dt may come in inp.dt (update(undefined, inp)): a computed double passed as an
    // argument to a non-inlined call is boxed (12–16 B), a Double field load is not
    // (D-ORC-5); a local const, not the reassigned parameter. The unary + on both
    // arms matters: a phi of the tagged parameter and the Double field load made
    // TurboFan box inp.dt into a fresh HeapNumber every update (12 B × 22 animators
    // = 247 B/frame, B3/motion-perf-critic; B3-fix-render).
    const dt = dtArg !== undefined ? +dtArg : inp.dt > 0 ? +inp.dt : 0;
    const speed = Math.max(0, inp.speed || 0);
    const face = inp.face ?? S.lastFace;
    FR[0] = face; FR[3] = Math.cos(face); FR[4] = Math.sin(face);
    const px = inp.x ?? 0, py = inp.y ?? 0;
    FR[1] = px; FR[2] = py;
    const ik = S.ik; ik.plant[0] = ik.plant[1] = 0; ik.kick = 0; ik.kickMiss = 0; ik.hands = 0;

    // 1. clocks + base layer
    // Blend speed follows the ground speed at ≤ blendAccel (a sudden stop or
    // a teleport must not snap idle ↔ sprint in one frame).
    const bMax = C.blendAccel_mps2 * dt;
    // U66 (D-U66-2, owner: "a player who stops must always go to idle"): below plantIdleSpeed the blend goes all
    // the way to the idle clip (a crawl kept a share of the jog's stride)
    S.blendSpeed += clamp((speed < C.plantIdleSpeed_mps ? 0 : speed) - S.blendSpeed, -bMax, bMax);
    locoWeights();
    let cyc = 0, wsum = 0;
    for (let i = 0; i < NL; i++) { const l = loco[i]; if (l.w > 0 && l.cyc) { cyc += l.w * l.cyc; wsum += l.w; } }
    if (wsum > 0) S.phase = (S.phase + S.blendSpeed * dt / (cyc / wsum)) % 1;
    if (idleLoco) S.idlePhase = (S.idlePhase + dt / (idleLoco.clip.cycle_s || 2)) % 1;

    const a = S.action;
    if (a) {
      const c = a.clip;
      if (c.mode === 'phase') {                        // looping action (celeb_run, gk_shuffle): distance or time
        if (c.cycleLength_m) a.t = (a.t + speed * dt / c.cycleLength_m) % 1;
        else a.t = (a.t + dt / (c.cycle_s || 1)) % 1;
        SAMPLE_KEY[0] = stepKey(a.t * c.nKeys);
        sampleClipK(c, qa, ra);
      } else {
        const wk = c.events.windup;
        const holding = inp.hold && wk >= 0 && !a.released;
        let adv = dt * a.rate;
        if (a.tAlign >= 0 && a.t < a.tAlign && a.warp !== 1) {     // warped until the align key
          const need = (a.tAlign - a.t) / a.warp;
          a.t = adv <= need ? a.t + adv * a.warp : a.tAlign + (adv - need);
        } else a.t += adv;
        if (holding && a.t > wk / c.fps) a.t = wk / c.fps;          // windupHold
        if (a.holdAt >= 0 && !a.released && a.t > a.holdAt) a.t = a.holdAt;   // U4: ground hold until release()
        if (a.t >= c.duration_s - 1e-9 && !c.loop && !a.holdEnd) {  // finished → back to locomotion
          S.action = null; startFade(c.fadeOut_s);
          sampleLoco();
        } else {
          const tt = Math.max(0, a.t);
          const key = Math.min(c.nKeys - 1, C.stepped ? Math.floor(tt * C.animFps + 1e-6) / C.animFps * c.fps : tt * c.fps);
          SAMPLE_KEY[0] = C.stepped ? Math.floor(key + 1e-6) : key;
          sampleClipK(c, qa, ra);
        }
      }
    } else sampleLoco();

    // 2. crossfade (rate-limited: the fade alone moves no joint more than maxDelta per update)
    if (S.fading) {
      let diff = 0;
      for (let j = 0; j < NJ; j++) diff = Math.max(diff, eulerDist(snapRot, qa, j));
      const lim = 0.95 * C.maxJointDeltaPerFrame_deg;
      let step = dt / Math.max(1e-3, S.fadeDur);
      // the output angle from the snapshot is fade·diff; keep its change per update ≤ lim
      if (diff > 1e-6) step = Math.min(step, lim / diff);
      S.fade = Math.min(1, S.fade + step);
      if (S.fade >= 1) S.fading = false;
      for (let i = 0; i < NJ * 3; i++) base[i] = snapRot[i] + (qa[i] - snapRot[i]) * S.fade;
      for (let i = 0; i < 3; i++) root[i] = snapR[i] + (ra[i] - snapR[i]) * S.fade;
    } else { base.set(qa); root.set(ra); }
    // per-clip armReach exception, blended with the fade weight (no hand pop)
    const reachTo = reachOf(S.action);
    // (store only on change: rig is a spread copy whose fields may be tagged, so every
    // double store would box a fresh HeapNumber — 1 per update in Chrome, B3/match-view)
    const reachNow = S.fading ? S.reachFrom + (reachTo - S.reachFrom) * S.fade : reachTo;
    if (rig.armExtra !== reachNow) rig.armExtra = reachNow;
    S.hasOutput = true;

    // 3. procedural layers (Euler)
    rot.set(base);
    // 3a. acceleration lean: target from forward accel, first-order lag, facing-scaled.
    // (not `inp.accel ?? expr`: the tagged/float phi boxed a HeapNumber per update in Chrome)
    let acc = dt > 0 ? (speed - S.prevSpeed) / dt : 0;
    if (inp.accel !== undefined) acc = +inp.accel;
    S.prevSpeed = speed;
    const inLoco = !S.action;
    const target = inLoco ? clamp(acc * C.leanPerAccel_deg, -C.leanMax_deg, C.leanMax_deg) : 0;
    S.lean += (target - S.lean) * (1 - Math.exp(-dt / Math.max(1e-3, C.leanTau_s)));
    const cf = FR[3], sf = FR[4];
    const lean = S.lean * (cf * cf + C.leanFacingNS * sf * sf);     // N/S: trunk pitch shears rows (D-MC1)
    if (lean !== 0) {
      // Pitch the trunk forward (pelvis rx −lean) and keep the legs' world pitch
      // (hips +lean) and the face upright (head +lean·0.5).
      rot[J.pelvis * 3] -= lean;
      rot[J.hipL * 3] += lean; rot[J.hipR * 3] += lean;
      rot[J.head * 3] += lean * 0.5;
    }
    // 3b. head look-at: yaw toward the target (char frame), clamped ±lookAtYaw, rate-limited.
    let yawT = 0, lookW = 0;
    if (inp.lookAt && inLoco) {
      W[0] = inp.lookAt[0] - px; W[1] = inp.lookAt[1] - py; w2c(W, 0);
      if (W[0] * W[0] + W[1] * W[1] > 1) {
        yawT = clamp(Math.atan2(-W[0], W[1]) / D2R, -C.lookAtYaw_deg, C.lookAtYaw_deg);
        lookW = 1;
      }
    }
    const maxStep = C.lookAtRate_dps * dt;
    S.lookYaw += clamp(yawT - S.lookYaw, -maxStep, maxStep);
    S.lookW += clamp(lookW - S.lookW, -dt * 6, dt * 6);
    if (S.lookW > 0) rot[J.head * 3 + 2] = rot[J.head * 3 + 2] * (1 - S.lookW) + S.lookYaw * S.lookW;

    // 4. FK
    fk(rig, rot, root, pose, inp.heightClass ?? 1);

    // 5. IK
    const P = pose.P;
    // 5a. foot plant (locomotion only): the whole footDown range below
    // footPlantMaxSpeed (jog), its first runPlantKeys keys at run/sprint speeds.
    const fullPlant = speed < C.footPlantMaxSpeed_mps;
    const plantOn = C.footPlant && inLoco && inp.x !== undefined && (fullPlant || (C.runPlantKeys > 0 && speed < C.runPlantMaxSpeed_mps));
    // U66: standing = the pure idle pose, no fade running: only then the feet are locked for the stand
    const standing = speed < C.plantIdleSpeed_mps, settled = standing && S.blendSpeed <= 0 && !S.fading;
    const pl0 = fullPlant ? plantLoco : domLoco(), pc = pl0.clip;
    const pk = (Math.floor(S.phase * pc.nKeys + 1e-6) | 0) % pc.nKeys;
    for (let sd = 0; sd < 2; sd++) {
      const pl = S.plant[sd], an = LEG[sd][2];
      let down = false;
      if (plantOn) {
        // U66: a lock taken in the stride (or before the stop) is let go: the leg comes back to the idle
        // stance and is locked there (it kept the stopped player in a running frame until he moved again)
        // (and a stander who turns takes his feet with him: the old lock crossed his legs)
        if (standing) down = settled && (pl.stand ? pl.fc === FR[3] && pl.fs === FR[4] : pl.w <= 0);
        else if (fullPlant) down = inRanges(pc.events.footDown[sd], pk);
        else { const si = pl0.stance[sd][pk]; down = si >= 0 && si < C.runPlantKeys; }
      }
      if (down && !pl.on) {                              // lock where the clip foot is now
        // char → world inline (this branch runs twice per cycle: too rarely for V8 to optimize a call)
        const ax = P[an * 3], ay = P[an * 3 + 1];
        pl.x = px + (-FR[4] * ax + FR[3] * ay) * RP; pl.y = py + (FR[3] * ax + FR[4] * ay) * RP; pl.z = P[an * 3 + 2];
        // run-speed plant: never lock below the rest ankle height (a low landing key would
        // hold the boot a row under the ground line while the body rises: 14-row frames)
        if (!fullPlant && pl.z < ankleRestZ) pl.z = ankleRestZ;
        pl.on = true; pl.w = 1; pl.stand = standing; pl.fc = FR[3]; pl.fs = FR[4];
      } else if (!down && pl.on) { pl.on = false; pl.stand = false; }
      if (!pl.on && pl.w > 0) pl.w = Math.max(0, pl.w - dt / Math.max(1e-3, C.plantRelease_s));
      if (pl.w > 0) {
        W[0] = pl.x - px; W[1] = pl.y - py; w2c(W, 0);
        const ex = W[0] - P[an * 3], ey = W[1] - P[an * 3 + 1];
        if (ex * ex + ey * ey > C.plantMaxStretch_rp * C.plantMaxStretch_rp) { pl.on = false; pl.w = 0; continue; }  // re-plant
        TG[0] = W[0]; TG[1] = W[1]; TG[2] = pl.z; TG[3] = pl.w;
        solveLeg(pose, sd, TG);
        // a planted (or releasing) foot keeps its boot (toe − bootRadius) ≥ 0.1 rp above the
        // ground: a swing key's pointed toe carried to the ground point pokes a row under it
        const toe = LEG[sd][3];
        if (P[toe * 3 + 2] < C.bootRadius_rp + 0.1) P[toe * 3 + 2] = C.bootRadius_rp + 0.1;
        ik.plant[sd] = pl.w;
      }
    }
    // 5b. kick contact: the kick foot meets the ball at the contact key.
    if (S.action && S.action.clip.events.contact && inp.ball) {
      const c = S.action.clip, k = c.events.contact.frame, sd = c.events.contact.foot;
      const dk = Math.abs(S.action.t * c.fps - k);
      const w = clamp(1 - dk / C.kickWindow_keys, 0, 1);
      if (w > 0) { ik.kick = w; FR[5] = w; kickIK(sd, inp.ball); ik.kickMiss = IK_MISS[0]; }
    }
    // 5c. keeper hands toward the ball around catch / apex (and holding after the catch).
    if (S.action && inp.ball) {
      const c = S.action.clip, e = c.events;
      const hk = e.catch >= 0 ? e.catch : (c.source === 'dive' ? e.apex : -1);
      if (hk >= 0) {
        const kNow = S.action.t * c.fps;
        const w = kNow >= hk ? clamp(1 - (kNow - hk) / (C.handsWindow_keys * (e.catch >= 0 ? 1 : 2)), 0, 1)   // U70: a caught ball is then carried by the clip (heldBall)
          : clamp(1 - (hk - kNow) / C.handsWindow_keys, 0, 1);
        if (w > 0) { ik.hands = w; FR[5] = w; handsIK(inp.ball); }
      }
    }
    // 5d. explicit targets
    const T2 = inp.ikTargets;
    if (T2) {
      if (T2.footL) targetIK(0, T2.footL, false);
      if (T2.footR) targetIK(1, T2.footR, false);
      if (T2.handL) targetIK(0, T2.handL, true);
      if (T2.handR) targetIK(1, T2.handR, true);
    }
    S.lastFace = face;
    return pose;
  }

  /**
   * The held ball (events.hold keys of the current action): writes the ball's
   * presentation position relative to the character's ground point into
   * out = [dx, dy, z] (world metres; z = the ball's LOWEST point, as
   * RenderView.ball) and returns true; false when no ball is held. The ball
   * centre is the midpoint of the two hands. dy is scaled by figureDepthScale
   * (D-DF3) because the hands are drawn with it and the ball pass is not — so the
   * drawn ball sits between the drawn hands (above the head in the throw-in
   * windup, DESIGN §7.3), plus the drawn figure's depth-pivot offset
   * (rig.depthPivot, projection.js figurePivotPx) for the same reason. Call after update().
   */
  function heldBall(out) {
    const a = S.action;
    if (!a) return false;
    const h = a.clip.events.hold;
    if (!h) return false;
    const k = Math.min(a.clip.nKeys - 1, Math.floor(Math.max(0, a.t) * a.clip.fps + 1e-6));   // U70: the last key stays held (the ball used to drop to the keeper's knees)
    if (k < h[0] || k > h[1] || (S.fading && S.fade < 0.5)) return false;
    const P = statureOf ? statureOf(pose.P) : pose.P, f = S.lastFace, c = Math.cos(f), s = Math.sin(f), RP = rig.rpMetres * figScale;
    // U70: past the wrists along the forearms (the ball lies in the palms, not on the wrists)
    const ux = P[J.haL * 3] + P[J.haR * 3] - P[J.elL * 3] - P[J.elR * 3], uy = P[J.haL * 3 + 1] + P[J.haR * 3 + 1] - P[J.elL * 3 + 1] - P[J.elR * 3 + 1], uz = P[J.haL * 3 + 2] + P[J.haR * 3 + 2] - P[J.elL * 3 + 2] - P[J.elR * 3 + 2];
    // …and up with the shrug of raised arms (skeleton-v2.js lifts shoulder, elbow and hand together)
    const lz = P[J.elL * 3 + 2] - P[J.shL * 3 + 2], lx = P[J.elL * 3] - P[J.shL * 3], ly = P[J.elL * 3 + 1] - P[J.shL * 3 + 1];
    const lift = (lz / (Math.sqrt(lx * lx + ly * ly + lz * lz) || 1) + 1) * 0.5, up = shrug * lift * lift;
    const un = PALM_RP / (Math.sqrt(ux * ux + uy * uy + uz * uz) || 1);
    const x = (P[J.haL * 3] + P[J.haR * 3]) / 2 + ux * un, y = (P[J.haL * 3 + 1] + P[J.haR * 3 + 1]) / 2 + uy * un, z = (P[J.haL * 3 + 2] + P[J.haR * 3 + 2]) / 2 + uz * un + up;
    out[0] = (-s * x + c * y) * RP;
    out[1] = (c * x + s * y) * RP * rig.depthScale;
    if (rig.depthPivot > 0 && P[J.head * 3 + 2] * RP >= rig.depthPivotMinHeadZ) {   // figurePivotPx in metres: (1 − k)·pivotY (inlined, allocation-free)
      const zL = P[J.anL * 3 + 2] * RP, zR = P[J.anR * 3 + 2] * RP, zm = zL < zR ? zL : zR;
      let wL = 1 - (zL - zm) / rig.depthPivot, wR = 1 - (zR - zm) / rig.depthPivot;
      if (wL < 0) wL = 0; if (wR < 0) wR = 0;
      const yL = s * P[J.anL * 3 + 1] * RP, yR = s * P[J.anR * 3 + 1] * RP;   // forward-only (no lateral bob), as the pass
      out[1] += (1 - rig.depthScale) * (wL * yL + wR * yR) / (wL + wR);
    }
    out[2] = Math.max(0, z * RP - C.ballRadius_m);
    return true;
  }

  /** Ball centre in the char frame (rp) into W[2..4]. */
  function ballChar(ball) {
    W[2] = ball.x - FR[1]; W[3] = ball.y - FR[2]; w2c(W, 2);
    W[4] = ((+ball.z || 0) + C.ballRadius_m) / RP;   // unary +: a number-typed phi (no boxed ball.z)
  }

  /** Kick-foot IK: the boot point (ankle→toe at contactAlong) ends bootR + ballR from the ball centre. */
  function kickIK(sd, ball) {
    const P = pose.P, an = LEG[sd][2], toe = LEG[sd][3];
    ballChar(ball);
    const u = C.contactAlong;
    const bx = P[an * 3] + (P[toe * 3] - P[an * 3]) * u, by = P[an * 3 + 1] + (P[toe * 3 + 1] - P[an * 3 + 1]) * u,
      bz = P[an * 3 + 2] + (P[toe * 3 + 2] - P[an * 3 + 2]) * u;
    let dx = W[2] - bx, dy = W[3] - by, dz = W[4] - bz;
    const n = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1; dx /= n; dy /= n; dz /= n;   // len3 inlined: a double returned from a non-inlined call is boxed
    const gap = C.ballRadius_m / RP + C.bootRadius_rp;
    // target for the boot point, then for the ankle (same foot offset)
    const tx = W[2] - dx * gap - (bx - P[an * 3]), ty = W[3] - dy * gap - (by - P[an * 3 + 1]), tz = W[4] - dz * gap - (bz - P[an * 3 + 2]);
    TG[0] = tx; TG[1] = ty; TG[2] = Math.max(tz, 0.4); TG[3] = FR[5];
    solveLeg(pose, sd, TG);
  }

  /** Keeper hands: either side of the ball, across the reach direction. */
  function handsIK(ball) {
    const P = pose.P;
    ballChar(ball);
    if (figure) {   // U70: the drawn ball relative to the DRAWN shoulders → the same reach from the clip's shoulders
      const Q = statureOf ? statureOf(P) : P;
      for (let k = 0; k < 3; k++) W[2 + k] = (P[J.shL * 3 + k] + P[J.shR * 3 + k]) / 2 + (W[2 + k] / figScale - (Q[J.shL * 3 + k] + Q[J.shR * 3 + k]) / 2) / armK;
    }
    const mx = (P[J.shL * 3] + P[J.shR * 3]) / 2, my = (P[J.shL * 3 + 1] + P[J.shR * 3 + 1]) / 2, mz = (P[J.shL * 3 + 2] + P[J.shR * 3 + 2]) / 2;
    let dx = W[2] - mx, dy = W[3] - my, dz = W[4] - mz;
    const n = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1; dx /= n; dy /= n; dz /= n;   // len3 inlined: a double returned from a non-inlined call is boxed
    let ox = 1 - dx * dx, oy = -dx * dy, oz = -dx * dz;          // char x minus its part along the reach
    let on = len3(ox, oy, oz);
    if (on < 0.3) { ox = -dz * dx; oy = -dz * dy; oz = 1 - dz * dz; on = len3(ox, oy, oz) || 1; }
    const half = C.ballRadius_m / RP + 0.3;
    ox *= half / on; oy *= half / on; oz *= half / on;
    const bx = W[2] - dx * 0.4, by = W[3] - dy * 0.4, bz = W[4] - dz * 0.4;   // palms on the near half
    TG[0] = bx - ox; TG[1] = by - oy; TG[2] = bz - oz; TG[3] = FR[5];
    solveArm(rig, pose, 0, TG);
    TG[0] = bx + ox; TG[1] = by + oy; TG[2] = bz + oz; TG[3] = FR[5];
    solveArm(rig, pose, 1, TG);
  }

  function targetIK(sd, t, arm) {
    W[2] = t[0] - FR[1]; W[3] = t[1] - FR[2]; w2c(W, 2);
    TG[0] = W[2]; TG[1] = W[3]; TG[2] = (t[2] || 0) / RP; TG[3] = 1;
    if (arm) solveArm(rig, pose, sd, TG); else solveLeg(pose, sd, TG);
  }

  /** Reset to idle locomotion (no fade), e.g. after a teleport. */
  function reset() {
    S.action = null; S.fading = false; S.fade = 1; S.hasOutput = false; S.lean = 0; S.lookYaw = 0; S.lookW = 0;
    S.phase = 0; S.idlePhase = 0; S.prevSpeed = 0; S.blendSpeed = 0;
    rig.armExtra = armBase; S.reachFrom = armBase;
    for (const p of S.plant) { p.on = false; p.w = 0; p.stand = false; }
  }

  return {
    rig, pose, rot, root, base, state: S, tuning: C, loco,
    play, release, holdAt, setRate, alignNow, stop, update, reset, alignKeyOf, heldBall,
    /** Current action clip name or null. */
    get action() { return S.action ? S.action.clip.name : null; },
    /** Current action clip time (s) or −1. */
    get actionTime() { return S.action ? S.action.t : -1; },
    /** Char-frame point (rp) → world metres for this animator (QA helpers). */
    charToWorld(x, y, face, out = [0, 0]) { return charToWorld(x, y, face, out); },
    worldToChar(dX, dY, face, out = [0, 0]) { return worldToChar(dX, dY, face, out); },
  };
}

export { ARM, LEG };
