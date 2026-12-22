// clip.js — animation clips: load + validate data/anim/*.json, mirror at load,
// and sample with interpolation (SYNTHESIS §4.3/§4.7, DESIGN.md §5,
// tools/anim/README.md "Clip convention").
//
// A JSON clip ({ name, fps, loop, mode, frames: [{ root, rot: [[rx,ry,rz]×16] }],
// events, cycleLength_m?, cycle_s? }) is compiled once into a flat, read-only
// Clip record:
//
//   {
//     name, fps, loop, mode: 'time'|'phase', nKeys, duration_s (= nKeys/fps; a
//     loop's last key blends back into key 0), cycleLength_m (phase clips moved
//     by distance), cycle_s (phase clips moved by time: idle; also the natural
//     period of locomotion clips),
//     rot:  Float32Array(nKeys·48)  local Euler degrees (joint order JOINTS)
//     root: Float32Array(nKeys·3)   root offset rp
//     events: { footDown: [[[k0,k1],…] (L), […] (R)], contact: {frame, foot:0|1}|null,
//               windup, release, apex, catch, takeoff, getup, headContact, drop: key|-1,
//               ground, airborne: [k0,k1]|null }
//     mirrored: bool, source: name of the JSON clip,
//     fadeIn_s, fadeOut_s: per-clip crossfade into / out of the clip (s; 0 = the
//               animator default blend.crossfade_s) — big pose changes (lying →
//               standing, hands at the hips → overhead) fade longer (B2-fix-anim),
//     armReach_rp: per-clip armReach.extra_rp exception (D-DF4 rig limit;
//               −1 = the rig default). Throw-in: hands clear the head (DESIGN §7.3)
//   }
//
// Optional JSON extensions (B2-fix-anim, D-FA1): top-level `fadeIn_s`,
// `fadeOut_s`, `armReach_rp`; events.hold = [k0, k1], the keys in which the
// ball is held in both hands (animator.heldBall places it between the hands).
//
// Mirroring (DESIGN.md §5 "Mirror clips at load"): swap the L/R joints, negate
// ry and rz (a reflection x → −x keeps rotations about x and flips those about
// y and z), negate root x, swap footDownL/R and the contact foot.
//
// Sampling: `sampleClip(clip, key, outRot, outRoot)` takes a fractional key
// (time·fps for time clips, phase·nKeys for phase clips), wraps it for loops
// (clamps otherwise) and interpolates the Euler angles of the two neighbouring
// keys (see sampleClip for why not slerp). Rotation math lives here too (Euler
// XYZ ↔ quaternion, angle) for QA metrics. Presentation code: Math.* is fine, the sim never
// reads poses. Hot-path functions take `out` buffers and allocate nothing.

import { JOINTS, NJ } from './skeleton.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;

/** Mirror pairs: joint index → its L/R counterpart. */
export const MIRROR_OF = Object.freeze(JOINTS.map((n) => {
  const m = n.endsWith('L') ? n.slice(0, -1) + 'R' : n.endsWith('R') ? n.slice(0, -1) + 'L' : n;
  return JOINTS.indexOf(m);
}));

/** Event names that hold a single key index. */
const KEY_EVENTS = ['windup', 'release', 'apex', 'catch', 'takeoff', 'getup', 'headContact', 'drop'];
/** Event names that hold one [k0, k1] key range. */
const RANGE_EVENTS = ['ground', 'airborne', 'hold'];

// ---------------------------------------------------------------- rotations

/** Euler XYZ degrees (R = Rx·Ry·Rz, the clip convention) → quaternion [w,x,y,z] at out[o..o+3]. */
export function eulerToQuat(rx, ry, rz, out, o = 0) {
  const a = rx * D2R * 0.5, b = ry * D2R * 0.5, c = rz * D2R * 0.5;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
  // qx(a) ⊗ qy(b) ⊗ qz(c)
  const w1 = ca * cb, x1 = sa * cb, y1 = ca * sb, z1 = sa * sb;          // qx ⊗ qy
  out[o] = w1 * cc - z1 * sc;
  out[o + 1] = x1 * cc + y1 * sc;
  out[o + 2] = y1 * cc - x1 * sc;
  out[o + 3] = z1 * cc + w1 * sc;
  return out;
}

/** Quaternion [w,x,y,z] at q[o] → Euler XYZ degrees (R = Rx·Ry·Rz) into out[oo..oo+2]. */
export function quatToEuler(q, o, out, oo = 0) {
  const w = q[o], x = q[o + 1], y = q[o + 2], z = q[o + 3];
  // Rotation matrix entries used by the XYZ decomposition (row-major m[r][c]).
  const m00 = 1 - 2 * (y * y + z * z), m01 = 2 * (x * y - w * z), m02 = 2 * (x * z + w * y);
  const m12 = 2 * (y * z - w * x), m22 = 1 - 2 * (x * x + y * y);
  const sb = Math.max(-1, Math.min(1, m02));
  out[oo + 1] = Math.asin(sb) * R2D;
  if (Math.abs(sb) < 0.99999) {
    out[oo] = Math.atan2(-m12, m22) * R2D;
    out[oo + 2] = Math.atan2(-m01, m00) * R2D;
  } else {                                     // gimbal lock: put everything into rx
    const m21 = 2 * (y * z + w * x), m11 = 1 - 2 * (x * x + z * z);
    out[oo] = Math.atan2(m21, m11) * R2D;
    out[oo + 2] = 0;
  }
  return out;
}

/** Rotation angle (degrees) between two unit quaternions. */
export function quatAngle(a, ao, b, bo) {
  const d = Math.abs(a[ao] * b[bo] + a[ao + 1] * b[bo + 1] + a[ao + 2] * b[bo + 2] + a[ao + 3] * b[bo + 3]);
  return 2 * Math.acos(Math.min(1, d)) * R2D;
}

// ---------------------------------------------------------------- validation

/**
 * Validate a parsed clip JSON against the §4.3 schema (the runtime subset of
 * tools/anim/validate.mjs: no FK/bone checks — those are the tool's job).
 * Returns { ok, errors: string[] }.
 */
export function validateClip(c) {
  const errors = [];
  const err = (m) => errors.push(m);
  if (!c || typeof c !== 'object') return { ok: false, errors: ['not an object'] };
  if (typeof c.name !== 'string' || !c.name) err('name missing');
  if (c.fps !== 12 && !(c.fps > 0)) err(`fps ${c.fps}`);
  if (c.mode !== 'time' && c.mode !== 'phase') err(`mode ${c.mode}`);
  if (typeof c.loop !== 'boolean') err('loop must be boolean');
  if (!Array.isArray(c.joints) || c.joints.join() !== JOINTS.join()) err('joints must be the §4.3 order');
  if (!Array.isArray(c.frames) || c.frames.length < 1) err('frames missing');
  else c.frames.forEach((f, k) => {
    if (!Array.isArray(f.root) || f.root.length !== 3 || !f.root.every(Number.isFinite)) err(`frame ${k}: root`);
    if (!Array.isArray(f.rot) || f.rot.length !== NJ) err(`frame ${k}: rot must have ${NJ} joints`);
    else f.rot.forEach((r, j) => {
      if (!Array.isArray(r) || r.length !== 3 || !r.every(Number.isFinite)) err(`frame ${k}: rot[${j}]`);
    });
  });
  for (const k of ['fadeIn_s', 'fadeOut_s', 'armReach_rp']) if (c[k] !== undefined && !(Number.isFinite(c[k]) && c[k] >= 0)) err(k);
  if (c.mode === 'phase' && !(c.cycleLength_m > 0) && !(c.cycle_s > 0)) err('phase clip needs cycleLength_m or cycle_s');
  const n = c.frames?.length || 0;
  const inKey = (k) => Number.isInteger(k) && k >= 0 && k < n;
  const ev = c.events || {};
  for (const s of ['footDownL', 'footDownR']) {
    if (ev[s] === undefined) continue;
    if (!Array.isArray(ev[s])) { err(`events.${s}`); continue; }
    ev[s].forEach((r, i) => { if (!Array.isArray(r) || !inKey(r[0]) || !inKey(r[1]) || r[1] < r[0]) err(`events.${s}[${i}]`); });
  }
  if (ev.contact !== undefined && (!inKey(ev.contact.frame) || !['L', 'R'].includes(ev.contact.foot))) err('events.contact');
  for (const k of KEY_EVENTS) if (ev[k] !== undefined && !inKey(ev[k])) err(`events.${k}`);
  for (const k of RANGE_EVENTS) if (ev[k] !== undefined && (!Array.isArray(ev[k]) || !inKey(ev[k][0]) || !inKey(ev[k][1]))) err(`events.${k}`);
  return { ok: errors.length === 0, errors };
}

// ---------------------------------------------------------------- compile

/**
 * Compile a clip JSON into a Clip record. Throws on schema errors.
 * opts.mirror: build the mirrored clip; opts.name: its name (default `<name>_R`
 * for a mirror). opts.cycle: a fallback { cycleLength_m, cycle_s } (tuning) for
 * phase clips whose JSON lacks one.
 */
export function compileClip(json, opts = {}) {
  const v = validateClip(json);
  if (!v.ok) throw new Error(`clip ${json?.name}: ${v.errors.slice(0, 4).join('; ')}`);
  const mirror = !!opts.mirror;
  const n = json.frames.length;
  const rot = new Float32Array(n * NJ * 3), root = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    const f = json.frames[k];
    for (let j = 0; j < NJ; j++) {
      const src = f.rot[mirror ? MIRROR_OF[j] : j];
      const o = (k * NJ + j) * 3;
      rot[o] = src[0];
      rot[o + 1] = mirror ? -src[1] : src[1];
      rot[o + 2] = mirror ? -src[2] : src[2];
    }
    root[k * 3] = mirror ? -f.root[0] : f.root[0]; root[k * 3 + 1] = f.root[1]; root[k * 3 + 2] = f.root[2];
  }
  const ev = json.events || {};
  const fd = [ev.footDownL || [], ev.footDownR || []].map((rs) => rs.map((r) => [r[0], r[1]]));
  if (mirror) fd.reverse();
  const events = { footDown: fd, contact: null };
  if (ev.contact) events.contact = { frame: ev.contact.frame, foot: (ev.contact.foot === 'R') !== mirror ? 1 : 0 };
  for (const k of KEY_EVENTS) events[k] = ev[k] ?? -1;
  for (const k of RANGE_EVENTS) events[k] = ev[k] ? [ev[k][0], ev[k][1]] : null;
  const fps = json.fps || 12;
  return Object.freeze({
    name: opts.name || (mirror ? `${json.name}_R` : json.name),
    source: json.name, mirrored: mirror,
    fps, loop: json.loop, mode: json.mode, nKeys: n,
    duration_s: n / fps,
    cycleLength_m: json.cycleLength_m ?? opts.cycle?.cycleLength_m ?? 0,
    cycle_s: json.cycle_s ?? opts.cycle?.cycle_s ?? 0,
    fadeIn_s: json.fadeIn_s ?? 0, fadeOut_s: json.fadeOut_s ?? 0, armReach_rp: json.armReach_rp ?? -1,
    rot, root, events,
  });
}

// ---------------------------------------------------------------- library

/**
 * Build the clip library from parsed JSON clips ({ name: json }).
 * `mirrors` maps a source clip to the name of its mirrored copy (default:
 * dive → dive_R, gk_shuffle → gk_shuffle_R; U13: slide → slide_R, the right leg leading; DESIGN.md §5). Clips that fail
 * validation are reported in `lib.errors` and left out (a bad file must not
 * take the whole game down).
 */
export function createClipLibrary(jsons, { mirrors = { dive: 'dive_R', dive_low: 'dive_low_R', gk_shuffle: 'gk_shuffle_R', slide: 'slide_R', skill_cut: 'skill_cut_R', skill_elastico: 'skill_elastico_R', skill_roulette: 'skill_roulette_R', steal: 'steal_R' }, cycles = {} } = {}) {
  const clips = {}, errors = {};
  for (const [name, json] of Object.entries(jsons)) {
    if (!json || name.startsWith('_')) continue;
    try {
      clips[name] = compileClip(json, { cycle: cycles[name] });
      if (mirrors[name]) clips[mirrors[name]] = compileClip(json, { mirror: true, name: mirrors[name], cycle: cycles[name] });
    } catch (e) { errors[name] = String(e.message || e); }
  }
  return { clips, errors, get: (n) => clips[n] || null, names: () => Object.keys(clips) };
}

/** Every clip shipped in data/anim/ (the clip viewer and loaders use this list). */
export const CLIP_NAMES = Object.freeze(['idle', 'jog', 'run', 'sprint', 'shot', 'pass', 'slide', 'header', 'fall', 'dive',
  'gk_catch', 'gk_throw', 'gk_shuffle', 'throwin', 'celeb_run', 'celeb_kneeslide',
  'divehead', 'roll', 'dive_low',   // U13: diving header, tumble after a hard foul; U15: low keeper dive
  'skill_cut', 'skill_knockon', 'skill_dragback',   // U16/R1: dribbling moves (skill_cut_R = mirror at load)
  'skill_elastico', 'skill_roulette',               // U17/R2 (+ _R mirrors at load); U60: the elastico replaces the stepover clip
  'steal',                                          // U72: standing steal (steal_R = mirror)
  'ctrl_thigh', 'ctrl_chest']);                      // U22 (D-U22-B1): first touch with the thigh / chest

/** Fetch + compile the clips (browser). `getJson(url)` defaults to fetch. */
export async function loadClipLibrary({ base = 'data/anim/', names = CLIP_NAMES, getJson = null, ...opts } = {}) {
  const get = getJson || (async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); });
  const jsons = {};
  const errs = {};
  await Promise.all(names.map(async (n) => {
    try { jsons[n] = await get(`${base}${n}.json`); } catch (e) { errs[n] = String(e.message || e); }
  }));
  const lib = createClipLibrary(jsons, opts);
  Object.assign(lib.errors, errs);
  return lib;
}

// ---------------------------------------------------------------- sampling

/** Wrap (loop) or clamp a fractional key into [0, nKeys) / [0, nKeys−1]. */
export function wrapKey(clip, key) {
  const n = clip.nKeys;
  if (clip.loop) { key %= n; if (key < 0) key += n; return key; }
  return key < 0 ? 0 : key > n - 1 ? n - 1 : key;
}

/**
 * Sample a clip at a fractional key (allocation-free) into Euler degrees.
 * outRot: Float32Array(48); outRoot: Float32Array(3) rp (optional). `step`
 * true = hold the key at floor(key) (pose stepping). Returns the wrapped key.
 *
 * Interpolation is per Euler component, in the clip's own authored angle
 * range (D-S4b-1): the clips are keyed as continuous Euler curves (an
 * overhead arm is shoulder rx 126 → 192°), and a shortest-arc quaternion
 * slerp would swing such an arm through the back once the angle passes 180°.
 * Neighbouring keys are < 150° apart (validate.mjs), so this is exact enough.
 */
export function sampleClip(clip, key, outRot, outRoot = null, step = false) {
  SAMPLE_KEY[0] = key;
  sampleClipK(clip, outRot, outRoot, step);
}

/**
 * sampleClip with the key passed in SAMPLE_KEY[0] — the hot-path form used by
 * the animator (a double argument to a non-inlined call is heap-boxed by V8).
 */
export const SAMPLE_KEY = new Float64Array(1);
export function sampleClipK(clip, outRot, outRoot = null, step = false) {
  const key = wrapKey(clip, SAMPLE_KEY[0]);
  let k0 = Math.floor(key + 1e-6), t = key - k0;
  if (k0 >= clip.nKeys) k0 = clip.nKeys - 1;
  if (step || t < 1e-6) t = 0;
  const k1 = t === 0 ? k0 : (clip.loop ? (k0 + 1) % clip.nKeys : Math.min(k0 + 1, clip.nKeys - 1));
  const r = clip.rot, o0 = k0 * NJ * 3, o1 = k1 * NJ * 3;
  for (let i = 0; i < NJ * 3; i++) {
    let d = r[o1 + i] - r[o0 + i];
    if (d > 180) d -= 360; else if (d < -180) d += 360;      // loop seams only (keys < 150° apart)
    outRot[i] = r[o0 + i] + d * t;
  }
  if (outRoot) for (let i = 0; i < 3; i++) outRoot[i] = clip.root[k0 * 3 + i] + (clip.root[k1 * 3 + i] - clip.root[k0 * 3 + i]) * t;
}

/** Per-joint Euler distance Σ|Δrx,Δry,Δrz| (degrees): an upper bound of the rotation angle between the two. */
export function eulerDist(a, b, j) {
  const o = j * 3;
  return Math.abs(a[o] - b[o]) + Math.abs(a[o + 1] - b[o + 1]) + Math.abs(a[o + 2] - b[o + 2]);
}

/** Rotation angle (degrees) between joint j of two Euler pose arrays (QA metric). */
const QA_ = new Float32Array(4), QB_ = new Float32Array(4);
export function jointAngle(a, b, j) {
  eulerToQuat(a[j * 3], a[j * 3 + 1], a[j * 3 + 2], QA_, 0);
  eulerToQuat(b[j * 3], b[j * 3 + 1], b[j * 3 + 2], QB_, 0);
  return quatAngle(QA_, 0, QB_, 0);
}

/** True if key k (integer) lies in one of the ranges [[k0,k1],…]. */
export function inRanges(ranges, k) {
  for (let i = 0; i < ranges.length; i++) if (k >= ranges[i][0] && k <= ranges[i][1]) return true;
  return false;
}
