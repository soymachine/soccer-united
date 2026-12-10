// view/characters.js — game data → CharacterDraw (SYNTHESIS §4.3 render
// contract) for the characters pass (engine/render/passes/characters.js).
//
// Two jobs:
//  1. Colours: kits (data/teams.json q12 values + pattern), skin and hair ramps,
//     keeper kit and gloves, all registered in the per-match palette as ramps.
//     Kits are flat (one palette index per slot, DESIGN.md §4). The
//     readability guard steps a kit colour by one q12 level (all channels ±16,
//     toward the side that separates it more) until its OKLab distance to every
//     grass colour is ≥ readabilityMinDE (0.10), at most 3 steps.
//  2. Pose: skeleton FK (engine/anim/skeleton.js) → world-axes joints and bone
//     axes, facing quantized to facingSteps (8) so a slowly turning figure only
//     changes at step boundaries, root snapped to integer world px.
//
//   const cv = createCharacterView({ T, palette });
//   const kit = cv.kitRamps(team.kits.home, 'BRA:home');   // { shirt, shirt2, shorts, socks, boots, pattern }
//   const skin = cv.skinRamp(2), hair = cv.hairRamp('blond');
//   const d = cv.createDraw();                              // reusable CharacterDraw
//   cv.pose(d, { x, y, face, rot, root, heightClass });     // FK + projection inputs (no allocation)
//   // animated (S4b): resolve the drawn facing first, then animate with it
//   const f = cv.resolveFace(d, face, true);
//   an.update(dt, { speed, face: f, x, y, ball });           // engine/anim/animator.js
//   cv.pose(d, { x, y, face: f, faceResolved: true, pose: an.pose });
//   d.ramps = { ...kit, skin, hair }; d.look.hairStyle = 'afro';
//
// CharacterDraw (consumed by the pass):
//   { id, objId, kind: 'outfield'|'keeper', rootPx: [ix, iy] (world px of the ground point),
//     depthKey (SZ·y), joints: Float32Array(18·3) metres root-relative world axes (16 joints + toes),
//     axes: Float32Array(27) pelvis/spine/head rotations (world axes, columns = bone x/y/z),
//     yawStep, face, ramps: { shirt, shirt2, shorts, socks, boots, skin, hair, glove },
//     pattern, look: { hairStyle, height }, flags (CHAR_FLAGS) }
//
// Presentation only: never feeds back into the sim.

import { createRig, createPose, fk, toWorld, yawStepOf, yawOfStep, NP } from '../../engine/anim/skeleton.js';
import { hexToRgb, deltaE, isQ12, q12rgb } from '../../engine/math/oklab.js';
import { SX, SY, SZ, PLAYER_SCALE } from '../pitch.js';

/** Hair colour → palette ramp (lit → dark) per docs/design/character.md §5. */
export const HAIR_RAMPS = {
  black: [[0, 0, 0]],
  darkbrown: [[64, 32, 16], [112, 32, 16]],
  brown: 'skin1', ginger: 'skin1',
  red: [[192, 64, 16], [144, 32, 16]],
  blond: [[240, 208, 96], [192, 160, 48]],
  grey: [[144, 144, 144], [96, 96, 96]],
};
/** Skin tones (lit, mid, dark) per character.md §5; index 1 = the ref ramp (palette 5/6/10). */
export const SKIN_RAMPS = [
  [[240, 160, 112], [208, 112, 64], [160, 80, 32]],
  [[240, 112, 16], [160, 64, 0], [112, 32, 16]],
  [[192, 96, 32], [144, 64, 16], [96, 32, 16]],
  [[144, 80, 32], [96, 48, 16], [64, 32, 16]],
  [[96, 48, 16], [64, 32, 0], [32, 16, 0]],
];

export function createCharacterView({ T, palette, rigOverride = null }) {
  const RC = T.render.characters || {};
  const rig = createRig(T.anim, rigOverride);
  const steps = RC.facingSteps || 8;
  const grass = [0, 1, 2].map((i) => T.render.palette.base[i]);
  const minDE = RC.readabilityMinDE ?? 0.10;
  const pose = createPose();
  const restZ = [rig.rest[2], rig.rest[5]];   // pelvis, spine rest z (rp): box anchors
  const hyst = (RC.facingHysteresis_deg ?? 6) * Math.PI / 180;
  // Step angles as a generic (PACKED_ELEMENTS) array: its doubles are stored as
  // heap numbers, so returning one from resolveFace hands out the existing
  // object instead of boxing a fresh double per call (allocation-free, D-ORC-5).
  const STEP_ANGLES = [null];
  for (let k = 0; k < steps; k++) STEP_ANGLES[k] = yawOfStep(k, steps);

  /** Min OKLab distance from a colour to the grass colours. */
  const grassDE = (rgb) => Math.min(...grass.map((g) => deltaE(rgb, g)));

  // Lit skin colours of every tone: shirts must not merge with bare arms/faces
  // (NED orange on the ref skin read as bare-chested, B2 style critic).
  const skinLit = SKIN_RAMPS.map((t) => t[0]);
  const skinMin = RC.skinClashDE ?? 0.08;
  const skinDE = (rgb) => Math.min(...skinLit.map((g) => deltaE(rgb, g)));

  /**
   * Readability guard (DESIGN.md §4): step the colour one q12 level at a time
   * (lighter or darker, whichever separates more) until dE ≥ minDE to the
   * grass (and, with `skin`, ≥ skinClashDE to every lit skin tone), ≤ 3 steps.
   * Returns { rgb, steps, dE (grass), skinDE }.
   */
  function readable(rgb, enabled = true, skin = false) {
    const margin = (c) => Math.min(grassDE(c) - minDE, skin ? skinDE(c) - skinMin : Infinity);
    let c = q12rgb(rgb), n = 0, m = margin(c);
    while (enabled && m < 0 && n < 3) {
      const up = c.map((v) => Math.min(240, v + 16)), dn = c.map((v) => Math.max(0, v - 16));
      const mu = margin(up), md = margin(dn);
      c = mu >= md ? up : dn; m = Math.max(mu, md); n++;
    }
    return { rgb: c, steps: n, dE: grassDE(c), skinDE: skinDE(c) };
  }

  /** Flat ramp of one colour (rgb or base palette index). */
  function flat(name, colour, guard = false, skin = false) {
    if (palette.hasRamp(name)) return palette.ramp(name);
    const idx = typeof colour === 'number' ? colour : palette.add(name, readable(colour, guard, skin).rgb);
    return palette.defineRamp(name, [idx, idx, idx, idx]);
  }

  /**
   * Kit → ramps. kit = a teams.json kit ({ pattern, q12: { shirt, shirt2, shorts, socks } })
   * or { shirt, shirt2, shorts, socks, boots } of base palette indices (ref scene).
   * opts.guard: readability guard (default on; off for the ref fixture, D-DL4).
   */
  function kitRamps(kit, name, opts = {}) {
    const guard = opts.guard ?? true;
    const src = kit.q12 || kit;
    const col = (k) => {
      const v = src[k] ?? src.shirt;
      return typeof v === 'number' ? v : hexToRgb(v);
    };
    return {
      shirt: flat(`kit:${name}:shirt`, col('shirt'), guard, true),
      shirt2: flat(`kit:${name}:shirt2`, col('shirt2'), guard, true),
      shorts: flat(`kit:${name}:shorts`, col('shorts'), guard),
      socks: flat(`kit:${name}:socks`, col('socks'), guard),
      boots: flat('kit:boots', typeof src.boots === 'number' ? src.boots : 3),
      pattern: kit.pattern || 'plain',
    };
  }

  /** Keeper kit from a teams.json team ({ gk: { q12|shirt, shorts, socks } }); gloves grey (8). */
  function keeperRamps(team, name, opts = {}) {
    const gk = team.gk || {};
    const k = { shirt: gk.q12 || gk.shirt || '#30A030', shirt2: gk.q12 || gk.shirt || '#30A030',
      shorts: gk.shorts || '#000000', socks: gk.socks || gk.q12 || '#30A030' };
    const r = kitRamps({ q12: k, pattern: 'plain' }, `${name}:gk`, opts);
    r.glove = flat('kit:glove', opts.gloveIndex ?? 8);
    return r;
  }

  /** Skin ramp by tone index (0..4); tone 1 = the ref palette 5/6/10. */
  function skinRamp(tone = 1) {
    const name = `skin:${tone}`;
    if (palette.hasRamp(name)) return palette.ramp(name);
    const t = SKIN_RAMPS[tone] || SKIN_RAMPS[1];
    const idx = t.map((c, i) => palette.add(`${name}:${i}`, c));
    return palette.defineRamp(name, [idx[0], idx[1], idx[2], idx[2]]);
  }

  /** Hair ramp by colour name; 'none' (bald) still returns a ramp (unused). */
  function hairRamp(colour = 'black') {
    const name = `hair:${colour}`;
    if (palette.hasRamp(name)) return palette.ramp(name);
    const h = HAIR_RAMPS[colour] || HAIR_RAMPS.black;
    if (h === 'skin1') { const s = skinRamp(1); return palette.defineRamp(name, palette.rampEntries(s)); }
    const idx = h.map((c, i) => palette.add(`${name}:${i}`, c));
    return palette.defineRamp(name, [idx[0], idx[1] ?? idx[0], idx[idx.length - 1], idx[idx.length - 1]]);
  }

  /** A reusable CharacterDraw. */
  function createDraw(id = 0) {
    return {
      id, objId: undefined, kind: 'outfield',
      rootPx: [0, 0], depthKey: 0,
      joints: new Float32Array(NP * 3), axes: new Float32Array(27), restZ,
      yawStep: 2, face: Math.PI / 2,
      ramps: { shirt: 0, shirt2: 0, shorts: 0, socks: 0, boots: 0, skin: 0, hair: 0, glove: 0 },
      pattern: 'plain', look: { hairStyle: 'short', height: 1 }, flags: 0,
      armFree: false,     // U3: true = the pass does not clamp the arms to armMaxX_px (referee signals)
      // pass-side caches (pattern / hair style ids), declared here so the object shape is stable
      _patName: null, _patId: 0, _hairName: null, _hairId: 0,
    };
  }

  /**
   * The facing a draw is rendered with: quantized to facingSteps unless
   * `continuous`; with `hysteresis`, keep d.yawStep until the facing is more
   * than half a step + facingHysteresis_deg away from it. Returns the angle and
   * stores the step in d.yawStep. Animated figures call this BEFORE
   * animator.update so world-locked feet (foot-plant IK) use the drawn facing.
   */
  function resolveFace(d, face, hysteresis = false, continuous = false) {
    let step = yawStepOf(face, steps);
    // Facing hysteresis: keep the previous step until the facing is more than
    // half a step + hysteresis away from it (no flicker at a step boundary).
    if (hysteresis && d.yawStep !== step) {
      const prevA = STEP_ANGLES[d.yawStep];
      let diff = face - prevA;
      diff -= 2 * Math.PI * Math.round(diff / (2 * Math.PI));
      if (Math.abs(diff) < Math.PI / steps + hyst) step = d.yawStep;
    }
    d.yawStep = step;
    return continuous ? face : STEP_ANGLES[step];
  }

  /**
   * resolveFace for a facing stored in an object field (`obj.face`, e.g. a
   * MatchState player): same result as resolveFace(d, obj.face, hysteresis),
   * but the double is read here instead of being passed as an argument
   * (a computed/loaded double crossing a non-inlined call is boxed, D-ORC-5).
   */
  function resolveFaceOf(d, obj, hysteresis = false) {
    const face = obj.face;
    let step = yawStepOf(face, steps);
    if (hysteresis && d.yawStep !== step) {
      let diff = face - STEP_ANGLES[d.yawStep];
      diff -= 2 * Math.PI * Math.round(diff / (2 * Math.PI));
      if (Math.abs(diff) < Math.PI / steps + hyst) step = d.yawStep;
    }
    d.yawStep = step;
    return STEP_ANGLES[step];
  }

  /**
   * Pose a draw (allocation-free).
   * s = { x, y (metres, ground point under the pelvis), face (rad), rot (Float32Array(48) deg | null),
   *       root ([dx,dy,dz] rp | null), heightClass (0..2), continuousYaw (bool), rootPx? ([ix, iy] override),
   *       hysteresis (bool: keep d.yawStep near a step boundary, render.json characters.facingHysteresis_deg),
   *       pose? (a posed skeleton, e.g. animator.pose — FK + IK already done: rot/root/heightClass are ignored),
   *       faceResolved? (bool: `face` is already the drawn facing from resolveFace) }
   */
  function poseDraw(d, s) {
    const face = s.faceResolved ? s.face : resolveFace(d, s.face, s.hysteresis, s.continuousYaw);
    if (s.pose) toWorld(rig, s.pose, face, d.joints, d.axes);
    else {
      fk(rig, s.rot || null, s.root || null, pose, s.heightClass ?? d.look.height ?? 1);
      toWorld(rig, pose, face, d.joints, d.axes);
    }
    // U8 (D-U8-2): figures drawn x PLAYER_SCALE (root-relative joints; shape px scale in the passes)
    if (PLAYER_SCALE !== 1) { const J = d.joints; for (let k = 0; k < J.length; k++) J[k] *= PLAYER_SCALE; }
    d.face = face;
    if (s.rootPx) { d.rootPx[0] = s.rootPx[0]; d.rootPx[1] = s.rootPx[1]; }
    else { d.rootPx[0] = Math.round(SX * s.x); d.rootPx[1] = Math.round(SY * s.y); }
    d.depthKey = SZ * (d.rootPx[1] / SY);
    return d;
  }

  /** Drawn angle of yaw step k (the shared heap number of the step table). */
  const stepAngle = (k) => STEP_ANGLES[k];

  return { rig, readable, grassDE, kitRamps, keeperRamps, skinRamp, hairRamp, createDraw, pose: poseDraw, resolveFace, resolveFaceOf, stepAngle, isQ12 };
}
