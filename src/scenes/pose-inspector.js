// pose-inspector.js — the POSE INSPECTOR model (owner request: "players don't render well in
// some orientations"; show the developer exactly which poses look defective). Pure: no DOM,
// no GL. The scene is src/scenes/poses.js (`?scene=poses`), the in-match capture hook is
// captureFigures() below (called from scenes/game.js only with ?debug).
//
//   const posed = poseSpec(spec, { lib, T });      // spec → the CharacterDraw joints/axes the
//                                                   // characters pass draws (deterministic)
//   const rep = makeReport({ spec, posed, note }); // one defect case (+ PNG data URLs by the scene)
//   checkReport(rep, { lib, T })                    // re-pose a clip report: same joints?
//   exportBundle(reports) / parseImport(text)       // one JSON file with every report
//   captureFigures({ view, mv, state, palette, frame }) → capture (every visible figure's draw)
//
// A spec (clip source) fully describes a pose:
//   { clip: 'loco'|'idle'|'run'|…|'dive_R', t (s, time clips), phase (0..1, phase clips),
//     speed (m/s: loco blend / phase-action ground speed), yawStep 0..7, angle_deg,
//     quantize: 'game' (drawn at yawStep·45°, as the match draws it) | 'raw' (drawn at angle_deg),
//     ik (ball-contact / keeper-hands IK), ball (a ball for the IK + drawn in the detail view),
//     stepped (animator key stepping, the game default), team, kit: 'home'|'away'|'gk',
//     look: { skin 0..4, hairColor, hairStyle, height 0..2 } }
// Posing = a fresh animator (engine/anim/animator.js) set to that clip time, one update with
// dt 0 (no fade, no lean, no foot plant: a still), FK + IK, then toWorld + PLAYER_SCALE exactly
// like game/view/characters.js pose() — so the stored joints ARE what the pixel pass draws.
//
// Yaw convention (skeleton.js): face 0 = screen-right (E), π/2 = toward the viewer (S),
// step k = k·45°: 0 E, 1 SE, 2 S, 3 SW, 4 W, 5 NW, 6 N, 7 NE.

import { createAnimator, alignKeyOf } from '../engine/anim/animator.js';
import { toWorld, NP } from '../engine/anim/skeleton.js';
import { PLAYER_SCALE, WORLD_SCALE } from '../game/pitch.js';
import { animFigure } from '../engine/model/body-v2.js';

export const REPORT_FORMAT = 'soccer-united-pose-reports';
export const CAPTURE_FORMAT = 'soccer-united-pose-capture';
export const FORMAT_VERSION = 1;
export const REPORTS_KEY = 'su.poseReports';
export const CAPTURES_KEY = 'su.poseCaptures';
export const MAX_CAPTURES = 4;
export const FACING_NAMES = Object.freeze(['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE']);
export const LOCO_CLIPS = Object.freeze(['idle', 'jog', 'run', 'sprint']);
export const HAIR_COLORS = Object.freeze(['black', 'darkbrown', 'brown', 'ginger', 'red', 'blond', 'grey', 'none']);
export const HAIR_STYLES = Object.freeze(['short', 'long', 'bald', 'afro', 'ponytail', 'curly']);

const TAU = 2 * Math.PI;
const D2R = Math.PI / 180;
const r6 = (v) => Math.round(v * 1e6) / 1e6;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// ---------------------------------------------------------------------------
// Facing
// ---------------------------------------------------------------------------
/** Yaw step of an angle (deg), 0..steps−1. */
export function stepOfAngle(deg, steps = 8) {
  const k = Math.round(deg / (360 / steps));
  return ((k % steps) + steps) % steps;
}
/** Angle (deg) of a step. */
export const angleOfStep = (k, steps = 8) => (((k % steps) + steps) % steps) * (360 / steps);
/**
 * The drawn step for an angle with the match's facing hysteresis (game/view/characters.js
 * resolveFace): keep `prev` until the angle is more than half a step + hyst_deg away from it.
 */
export function resolveStep(deg, prev, hyst_deg = 6, steps = 8) {
  const step = stepOfAngle(deg, steps);
  if (prev === undefined || prev === null || prev < 0 || prev === step) return step;
  let diff = deg - angleOfStep(prev, steps);
  diff -= 360 * Math.round(diff / 360);
  return Math.abs(diff) < 180 / steps + hyst_deg ? prev : step;
}
/** Normalise degrees into [0, 360). */
export const wrapDeg = (d) => ((d % 360) + 360) % 360;

// ---------------------------------------------------------------------------
// Clip timelines
// ---------------------------------------------------------------------------
/** Names the inspector offers: 'loco' (speed-blended locomotion), every clip of the library, mirrors. */
export function clipNames(lib, order = null) {
  const have = lib.names();
  const base = (order || have).filter((n) => have.includes(n) && !n.endsWith('_R'));
  return ['loco', ...base, ...have.filter((n) => n.endsWith('_R'))];
}
const isLoco = (name) => name === 'loco' || LOCO_CLIPS.includes(name);

/**
 * Timeline of a clip in the inspector: mode 'time' (one-shot, t in s, keys at k/fps) or
 * 'phase' (loops driven by distance / time: phase 0..1, keys at k/nKeys).
 * period_s: the time one phase cycle takes at `speed` (info only).
 */
export function clipTimeline(lib, name, speed = 0) {
  if (name === 'loco') {
    const c = lib.get(speed > 0.01 ? 'run' : 'idle') || lib.get('idle');
    return { name, mode: 'phase', nKeys: 8, fps: 12, period_s: speed > 0.01 ? (c?.cycleLength_m || 4) / speed : (c?.cycle_s || 2.33), loco: true };
  }
  const c = lib.get(name);
  if (!c) throw new Error(`pose inspector: unknown clip '${name}'`);
  if (c.mode === 'phase' || isLoco(name)) {
    const period = c.cycleLength_m ? (speed > 0.01 ? c.cycleLength_m / speed : c.cycleLength_m / 4) : (c.cycle_s || c.nKeys / c.fps);
    return { name, mode: 'phase', nKeys: c.nKeys, fps: c.fps, period_s: period, loco: isLoco(name), events: c.events };
  }
  return { name, mode: 'time', nKeys: c.nKeys, fps: c.fps, duration_s: c.duration_s, period_s: c.duration_s, events: c.events };
}
/** Key index of a spec on its timeline. */
export function keyOf(tl, spec) {
  if (tl.mode === 'phase') return clamp(Math.floor(wrap01(spec.phase ?? 0) * tl.nKeys + 1e-6), 0, tl.nKeys - 1);
  return clamp(Math.floor((spec.t ?? 0) * tl.fps + 1e-6), 0, tl.nKeys - 1);
}
/** Spec time fields for key k (exactly on the key). */
export function atKey(tl, k) {
  const kk = clamp(Math.round(k), 0, tl.nKeys - 1);
  // exact values (no rounding): the animator floors t·fps / phase·nKeys with a 1e-6 margin only
  return tl.mode === 'phase' ? { phase: kk / tl.nKeys, t: kk / tl.nKeys * tl.period_s } : { t: kk / tl.fps, phase: 0 };
}
/** n evenly spaced spec times over the clip (columns of the sheet in 'even' mode). */
export function evenTimes(tl, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    if (tl.mode === 'phase') { const ph = i / n; out.push({ phase: ph, t: ph * tl.period_s }); }
    else { const t = n > 1 ? i / (n - 1) * (tl.nKeys - 1) / tl.fps : 0; out.push({ t, phase: 0 }); }
  }
  return out;
}
function wrap01(p) { p %= 1; return p < 0 ? p + 1 : p; }

// ---------------------------------------------------------------------------
// Spec → pose
// ---------------------------------------------------------------------------
export const DEFAULT_SPEC = Object.freeze({
  clip: 'loco', t: 0, phase: 0, speed: 5, yawStep: 2, angle_deg: 90, quantize: 'game',
  ik: true, ball: true, stepped: true, team: '', kit: 'home',
  look: Object.freeze({ skin: 1, hairColor: 'black', hairStyle: 'short', height: 1 }),
});

/** Fill a (partial) spec with defaults; numbers clamped; returns a new object. */
export function normalizeSpec(s = {}, lib = null) {
  const d = DEFAULT_SPEC;
  const o = { ...d, ...s, look: { ...d.look, ...(s.look || {}) } };
  if (lib && o.clip !== 'loco' && !lib.get(o.clip)) o.clip = 'loco';
  o.t = Math.max(0, +o.t || 0);
  o.phase = wrap01(+o.phase || 0);
  o.speed = clamp(+o.speed || 0, 0, 12);
  o.yawStep = ((Math.round(+o.yawStep || 0) % 8) + 8) % 8;
  o.angle_deg = wrapDeg(Number.isFinite(+o.angle_deg) ? +o.angle_deg : angleOfStep(o.yawStep));
  o.quantize = o.quantize === 'raw' ? 'raw' : 'game';
  o.ik = o.ik !== false; o.ball = o.ball !== false; o.stepped = o.stepped !== false;
  o.kit = ['home', 'away', 'gk'].includes(o.kit) ? o.kit : 'home';
  o.look.skin = clamp(Math.round(+o.look.skin), 0, 4) || 0;
  o.look.height = clamp(Math.round(+o.look.height), 0, 2);
  if (!Number.isFinite(o.look.height)) o.look.height = 1;
  if (!HAIR_COLORS.includes(o.look.hairColor)) o.look.hairColor = 'black';
  if (!HAIR_STYLES.includes(o.look.hairStyle)) o.look.hairStyle = 'short';
  return o;
}

/** The drawn facing (rad) of a spec. */
export function faceOf(spec) {
  return spec.quantize === 'raw' ? spec.angle_deg * D2R : spec.yawStep * (TAU / 8);
}

/**
 * Ball for the IK (and the detail view), relative to the figure's ground point (m), at the
 * clip's contact spot (as the anim scene places it). null: the clip has no ball moment.
 * Held-ball clips (throw-in, keeper throw) return { held: true }: the ball is in the hands.
 */
// lint-allow note: Math.cos/sin below are presentation only (the inspector never feeds the sim).
export function ballSpot(clip, face, t = 0) {
  if (!clip) return null;
  const e = clip.events;
  if (e.hold && (!(e.catch >= 0) || t * clip.fps >= e.catch + 1 - 1e-6)) return { held: true, x: 0, y: 0, z: 0 };
  if (!(e.contact || e.catch >= 0 || clip.source === 'dive' || e.headContact >= 0)) return null;
  const cf = Math.cos(face), sf = Math.sin(face);   // lint-allow: presentation (inspector only)
  let fwd = 0.42, side = 0, z = 0;
  if (e.contact) side = (e.contact.foot ? 1 : -1) * 0.12;
  else if (e.catch >= 0) { fwd = 0.35; z = 0.95; }
  else if (e.headContact >= 0) { fwd = 0.25; z = 1.75; }
  else { fwd = 0; side = (clip.mirrored ? 1 : -1) * 1.0; z = 0.6; }
  return { held: false, x: cf * fwd - sf * side, y: sf * fwd + cf * side, z };
}

/**
 * Pose a spec. env = { lib, T }. Returns
 *   { joints: Float32Array(54) (world-axes metres, root-relative, × PLAYER_SCALE — the
 *     CharacterDraw joints), axes: Float32Array(27), face (rad), yawStep, key, t, phase,
 *     clip (resolved), ball: { x, y, z }|null (m, relative; z = lowest point), held (bool),
 *     ik: { kick, hands } }
 */
export function poseSpec(specIn, { lib, T }) {
  const spec = normalizeSpec(specIn, lib);
  const name = spec.clip, loco = isLoco(name);
  const an = createAnimator({
    lib, T, figure: animFigure(PLAYER_SCALE),
    blend: name === 'loco' ? null : loco ? [[name, 0]] : null,
    tuning: { stepped: spec.stepped, footPlant: false },
  });
  const tl = clipTimeline(lib, name, spec.speed);
  const face = faceOf(spec);
  const clip = name === 'loco' ? null : lib.get(name);
  let speed = name === 'idle' ? 0 : spec.speed;
  let ball = null, held = false;
  if (loco) {
    an.state.phase = spec.phase; an.state.idlePhase = spec.phase;
    an.state.blendSpeed = speed;
  } else {
    an.play(name, { fade: false, at: spec.t });
    const a = an.state.action;
    if (clip.mode === 'phase') a.t = spec.phase;
    else { a.t = Math.min(spec.t, (clip.nKeys - 1) / clip.fps); a.holdEnd = true; }
    if (clip.mode !== 'phase') speed = 0;
    an.state.blendSpeed = speed;
    // U59: the editor's match motion gives the real ball (relative m) instead of the contact spot
    const b = spec.ball ? (specIn.ballAt ? { held: false, ...specIn.ballAt } : ballSpot(clip, face, spec.t)) : null;
    if (b && b.held) held = true;
    else if (b) ball = b;
  }
  const inp = { speed, face, x: 0, y: 0, accel: 0, heightClass: spec.look.height, ball: spec.ik && ball ? { x: ball.x, y: ball.y, z: ball.z } : null, hold: false };
  an.update(0, inp);
  const joints = new Float32Array(NP * 3), axes = new Float32Array(27);
  toWorld(an.rig, an.pose, face, joints, axes);
  if (PLAYER_SCALE !== 1) for (let k = 0; k < joints.length; k++) joints[k] *= PLAYER_SCALE;
  let heldOff = null;
  if (held) { const off = [0, 0, 0]; if (an.heldBall(off)) heldOff = off; else held = false; }
  // the ball is shown until one key after contact (then it would have left)
  let showBall = ball;
  if (ball && clip && clip.mode !== 'phase' && !specIn.ballAt) {   // U59: a real (match motion) ball stays
    const ak = alignKeyOf(clip);
    if (ak >= 0 && clip.events.contact && spec.t * clip.fps > ak + 1 + 1e-6) showBall = null;
  }
  return {
    spec, joints, axes, face, yawStep: spec.quantize === 'raw' ? stepOfAngle(spec.angle_deg) : spec.yawStep,
    key: keyOf(tl, spec), t: tl.mode === 'phase' ? r6(spec.phase * tl.period_s) : spec.t, phase: spec.phase, timeline: tl,
    ball: heldOff ? { x: heldOff[0], y: heldOff[1], z: heldOff[2] } : showBall ? { x: showBall.x, y: showBall.y, z: showBall.z } : null,
    held: !!heldOff, ik: { kick: an.state.ik.kick, hands: an.state.ik.hands },
    action: an.action,
  };
}

// ---------------------------------------------------------------------------
// Captured figures (in-match snapshot)
// ---------------------------------------------------------------------------
/** Rotate a figure's world joints / axes from its facing to `face` (rad) about the vertical. */
export function rotateFigure(joints, axes, fromFace, toFace, outJ = new Float32Array(joints.length), outA = new Float32Array(27)) {
  const d = toFace - fromFace, c = Math.cos(d), s = Math.sin(d);   // lint-allow: presentation (inspector only)
  for (let i = 0; i < joints.length; i += 3) {
    const x = joints[i], y = joints[i + 1];
    outJ[i] = c * x - s * y; outJ[i + 1] = s * x + c * y; outJ[i + 2] = joints[i + 2];
  }
  if (axes) for (let a = 0; a < 3; a++) for (let col = 0; col < 3; col++) {
    const o = a * 9, x = axes[o + col], y = axes[o + 3 + col];
    outA[o + col] = c * x - s * y; outA[o + 3 + col] = s * x + c * y; outA[o + 6 + col] = axes[o + 6 + col];
  }
  return { joints: outJ, axes: outA };
}

const RAMP_SLOTS = ['shirt', 'shirt2', 'shorts', 'socks', 'boots', 'skin', 'hair', 'glove'];
/** A palette ramp id → its 4 RGB colours. */
export function rampRGB(palette, id) {
  const e = palette.rampEntries(id);
  return e ? e.map((i) => palette.colours[i].slice()) : null;
}

/**
 * Snapshot every visible figure of a match frame: the exact per-figure render state the view
 * built (joints, axes, yawStep, face, look, kit ramps as RGB, pattern, kind, flags) plus the
 * animation state when the match view has it (clip, time, speed) and the player identity.
 *   o = { view (RenderView: characters, camPx), mv (view/match.js: draws, animators, players),
 *         state (MatchState), setup ({ teams }), palette, frame: [fw, fh], margin_px, T }
 */
export function captureFigures({ view, mv = null, state = null, setup = null, palette, frame = [320, 256], margin_px = 24, now = new Date(), tick = null }) {
  const cam = view.camPx || [0, 0];
  const figs = [];
  const list = view.characters || [];
  for (let n = 0; n < list.length; n++) {
    const d = list[n];
    const sx = d.rootPx[0] - cam[0], sy = d.rootPx[1] - cam[1];
    if (sx < -margin_px || sy < -margin_px || sx > frame[0] + margin_px || sy > frame[1] + margin_px + 40) continue;
    const i = mv ? mv.draws.indexOf(d) : -1;
    const ramps = {};
    for (const k of RAMP_SLOTS) if (d.ramps[k] !== undefined) ramps[k] = rampRGB(palette, d.ramps[k]);
    const f = {
      n: figs.length, index: i, role: i >= 0 ? (d.kind === 'keeper' ? 'keeper' : 'outfield') : 'referee',
      screen: [sx, sy], rootPx: [d.rootPx[0], d.rootPx[1]],
      yawStep: d.yawStep, face: r6(d.face), angle_deg: r6(wrapDeg(d.face / D2R)),
      kind: d.kind, pattern: d.pattern || 'plain', look: { ...d.look }, flags: d.flags || 0, armFree: !!d.armFree,
      restZ: d.restZ ? [d.restZ[0], d.restZ[1]] : null,
      joints: Array.from(d.joints, r6), axes: Array.from(d.axes, r6), ramps,
    };
    if (i >= 0 && mv) {
      const an = mv.animators[i], r = mv.players[i];
      f.anim = { clip: an.action || 'loco', t: an.actionTime >= 0 ? r6(an.actionTime) : null, phase: r6(an.state.phase), speed: r6(r.speed), blendSpeed: r6(an.state.blendSpeed) };
      if (state) {
        const p = state.players[i], t = setup?.teams?.[r.team];
        const pl = t?.players?.find((q) => q.num === p.num);
        f.player = { team: t?.code || `T${r.team}`, side: r.team, num: p.num, name: pl?.name || '', act: p.act, face_sim: r6(p.face) };
      }
    }
    figs.push(f);
  }
  return {
    format: CAPTURE_FORMAT, version: FORMAT_VERSION, id: `cap-${now.getTime().toString(36)}`, date: now.toISOString(),
    tick: tick ?? state?.tick ?? null, camPx: [cam[0], cam[1]], frame: [frame[0], frame[1]],
    playerScale: PLAYER_SCALE, worldScale: WORLD_SCALE, figures: figs,
  };
}

/** Saved captures (newest first). */
export function loadCaptures(storage) {
  try { const v = JSON.parse(storage?.getItem(CAPTURES_KEY) || '[]'); return Array.isArray(v) ? v.filter((c) => c && c.format === CAPTURE_FORMAT) : []; } catch { return []; }
}
/** Save a capture (keeps the newest MAX_CAPTURES; drops older ones when the quota is hit). */
export function saveCapture(storage, cap) {
  let list = [cap, ...loadCaptures(storage).filter((c) => c.id !== cap.id)].slice(0, MAX_CAPTURES);
  while (list.length) {
    try { storage.setItem(CAPTURES_KEY, JSON.stringify(list)); return { ok: true, kept: list.length }; } catch (e) {
      if (list.length === 1) return { ok: false, error: String(e?.message || e) };
      list = list.slice(0, -1);
    }
  }
  return { ok: false, error: 'empty' };
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------
let idN = 0;
/** A short unique id. */
export function newId(now = Date.now()) { idN = (idN + 1) % 1296; return `r${now.toString(36)}${idN.toString(36).padStart(2, '0')}`; }

/**
 * One defect case. Clip source: { spec, posed } (posed = poseSpec(spec)); capture source:
 * { figure (a capture figure, possibly turned), capture (meta) }. png / png3d: data URLs.
 */
export function makeReport({ spec = null, posed = null, figure = null, capture = null, note = '', png = null, png3d = null, team = null, now = new Date(), id = null }) {
  const base = { id: id || newId(now.getTime()), date: now.toISOString(), note: String(note || ''), playerScale: PLAYER_SCALE, worldScale: WORLD_SCALE };
  if (spec && posed) {
    const s = posed.spec;
    return {
      ...base, source: 'clip',
      clip: s.clip, mode: posed.timeline.mode, t: posed.timeline.mode === 'phase' ? posed.t : s.t, phase: s.phase, frameKey: posed.key,
      yawStep: posed.yawStep, angle_deg: r6(s.quantize === 'raw' ? s.angle_deg : angleOfStep(s.yawStep)), quantize: s.quantize,
      speed: s.speed, team: s.team || team || '', kit: s.kit, look: { ...s.look }, ik: s.ik, ball: s.ball, stepped: s.stepped,
      spec: { ...s, look: { ...s.look } },
      joints: Array.from(posed.joints, r6), axes: Array.from(posed.axes, r6),
      png, png3d,
    };
  }
  if (figure) {
    const a = figure.anim || {};
    return {
      ...base, source: 'capture',
      clip: a.clip || 'unknown', t: a.t ?? null, phase: a.phase ?? null, frameKey: null,
      yawStep: figure.yawStep, angle_deg: figure.angle_deg, quantize: 'game', speed: a.speed ?? null,
      team: figure.player?.team || '', kit: figure.kind === 'keeper' ? 'gk' : '', look: { ...figure.look }, ik: true, ball: false,
      capture: capture ? { id: capture.id, date: capture.date, tick: capture.tick } : null,
      figure: { ...figure },
      joints: Array.from(figure.joints, r6), axes: Array.from(figure.axes, r6),
      png, png3d,
    };
  }
  throw new Error('makeReport: needs { spec, posed } or { figure }');
}

/** Largest |Δ| between two joint arrays (m). */
export function jointsDiff(a, b) {
  if (!a || !b || a.length !== b.length) return Infinity;
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]));
  return m;
}
/** Re-pose a clip report: { ok, maxErr_m } (capture reports are their own joints: ok). */
export function checkReport(rep, env, tol = 1e-5) {
  if (rep.source !== 'clip') return { ok: true, maxErr_m: 0 };
  const p = poseSpec(rep.spec, env);
  const e = jointsDiff(rep.joints, Array.from(p.joints, r6));
  return { ok: e <= tol, maxErr_m: e };
}

/** Basic shape check of a report (import). */
export function validReport(r) {
  return !!r && typeof r === 'object' && typeof r.id === 'string' && (r.source === 'clip' || r.source === 'capture') &&
    Array.isArray(r.joints) && r.joints.length === NP * 3 && (r.source !== 'clip' || (r.spec && typeof r.spec.clip === 'string'));
}

/** The export file: every report (PNGs inline as data URLs unless images: false). */
export function exportBundle(reports, { images = true, now = new Date(), meta = {} } = {}) {
  return {
    format: REPORT_FORMAT, version: FORMAT_VERSION, date: now.toISOString(), count: reports.length,
    playerScale: PLAYER_SCALE, worldScale: WORLD_SCALE, ...meta,
    howto: 'Open index.html?scene=poses, IMPORT this file, then OPEN a report to see the exact case.',
    reports: reports.map((r) => (images ? r : { ...r, png: null, png3d: null })),
  };
}

/**
 * Parse an imported text: a report bundle, a single report, an array of reports, or a capture.
 * Returns { kind: 'reports', reports, skipped } | { kind: 'capture', capture }. Throws on junk.
 */
export function parseImport(text) {
  let o;
  try { o = typeof text === 'string' ? JSON.parse(text) : text; } catch { throw new Error('not valid JSON'); }
  if (o && o.format === CAPTURE_FORMAT) {
    if (!Array.isArray(o.figures)) throw new Error('capture without figures');
    return { kind: 'capture', capture: o };
  }
  const arr = Array.isArray(o) ? o : o && o.format === REPORT_FORMAT ? o.reports : o && o.joints ? [o] : null;
  if (!Array.isArray(arr)) throw new Error('not a pose report file');
  const reports = arr.filter(validReport), skipped = arr.length - reports.length;
  return { kind: 'reports', reports, skipped };
}

/** Merge imported reports into a list (same id: the imported one wins). Returns the new list. */
export function mergeReports(list, add) {
  const out = list.slice();
  for (const r of add) { const i = out.findIndex((q) => q.id === r.id); if (i >= 0) out[i] = r; else out.push(r); }
  return out;
}

export function loadReports(storage) {
  try { const v = JSON.parse(storage?.getItem(REPORTS_KEY) || '[]'); return Array.isArray(v) ? v.filter(validReport) : []; } catch { return []; }
}
/**
 * Persist the list. When the quota is hit the 3D-reference PNGs, then the pixel PNGs of the
 * oldest reports are left out of the saved copy (the in-memory list keeps them).
 */
export function saveReports(storage, list) {
  if (!storage) return { ok: false, error: 'no storage' };
  let copy = list;
  for (let pass = 0; pass < 3; pass++) {
    try { storage.setItem(REPORTS_KEY, JSON.stringify(copy)); return { ok: true, trimmed: pass }; } catch (e) {
      if (pass === 0) copy = list.map((r) => ({ ...r, png3d: null }));
      else if (pass === 1) copy = list.map((r) => ({ ...r, png3d: null, png: null }));
      else return { ok: false, error: String(e?.message || e) };
    }
  }
  return { ok: false, error: 'quota' };
}

/** One-line summary of a report (list rows, contact sheet). */
export function reportTitle(r) {
  const f = FACING_NAMES[r.yawStep] ?? '?';
  const time = r.source === 'clip'
    ? (r.mode === 'phase' ? `ph ${(+r.phase).toFixed(3)}` : `t ${(+r.t).toFixed(3)}s`)
    : `t ${r.t == null ? '-' : (+r.t).toFixed(2)}`;
  return `${r.clip} k${r.frameKey ?? '-'} ${time} · ${f}(${r.yawStep}) ${(+r.angle_deg).toFixed(0)}°${r.quantize === 'raw' ? ' raw' : ''}` +
    (r.speed && r.mode !== 'time' ? ` · ${(+r.speed).toFixed(1)} m/s` : '') + (r.source === 'capture' ? ` · MATCH ${r.team} ${r.figure?.player?.num ?? ''}` : '');
}
