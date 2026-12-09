// tuning.js — load data/tuning/{render,gameplay,ai,camera,anim}.json and
// resolve the per-match option overrides (difficulty, pitch type,
// aftertouch strength). Every module reads its numbers from the resulting
// tuning object T (modules expose configure(T) or take T as an argument).
//
// T = {
//   render, gameplay, ai, camera, anim,          // the raw JSON files (mutable: dev overlay edits live)
//   options: { difficulty, pitchType, aftertouch },
// }
// plus resolved views (recomputed by applyOptions):
//   T.ai.level              = T.ai.levels[difficulty]
//   T.gameplay.surface      = T.gameplay.pitchTypes[pitchType]
//   T.gameplay.aftertouch.mul = T.gameplay.aftertouch.optionMul[aftertouch]
//
// Keys starting with "_" are documentation and are ignored by code.

export const TUNING_FILES = Object.freeze(['render', 'gameplay', 'ai', 'camera', 'anim']);
export const DEFAULT_OPTIONS = Object.freeze({ difficulty: 'normal', pitchType: 'normal', aftertouch: 'normal' });

/**
 * U6 (D-U6-game-5): OPTIONS → BALL PHYSICS sliders. Multipliers on the tuned ball (1 = as tuned):
 * speed (every kick's speed), gravity (lofted kicks keep their path and come down sooner),
 * drag (air), friction (rolling), bounce (vertical restitution), curl (spin / aftertouch bend).
 * The match keeps them in state.aux bp* (createMatch setup.ball); online the host's apply.
 */
export const BALL_OPTS = Object.freeze([
  { key: 'speed', label: 'BALL SPEED', min: 0.7, max: 1.5, step: 0.05, def: 1 },
  { key: 'gravity', label: 'GRAVITY', min: 0.6, max: 1.8, step: 0.1, def: 1 },
  { key: 'drag', label: 'AIR DRAG', min: 0, max: 2, step: 0.1, def: 1 },
  { key: 'friction', label: 'GRASS FRICTION', min: 0.4, max: 2, step: 0.1, def: 1 },
  { key: 'bounce', label: 'BOUNCE', min: 0.4, max: 1.5, step: 0.1, def: 1 },
  { key: 'curl', label: 'SPIN / CURL', min: 0, max: 2, step: 0.1, def: 1 },
].map((o) => Object.freeze(o)));

/** Clamp a ball options object to BALL_OPTS ranges (2 decimals); missing / bad keys → 1. */
export function normalizeBallOpts(o) {
  const out = {};
  for (const d of BALL_OPTS) {
    const v = Number(o?.[d.key]);
    out[d.key] = Number.isFinite(v) ? Math.round(Math.min(d.max, Math.max(d.min, v)) * 100) / 100 : d.def;
  }
  return out;
}
/** True when every ball option is at its default (a match without custom ball physics). */
export function isDefaultBall(o) { return BALL_OPTS.every((d) => (o?.[d.key] ?? d.def) === d.def); }

/** Default JSON reader (browser / any env with fetch). Paths are relative to the page. */
async function fetchJson(path) {
  const r = await fetch(path, { cache: 'no-store' });
  if (!r.ok) throw new Error(`tuning: ${path} → HTTP ${r.status}`);
  return r.json();
}

/**
 * Load all tuning files.
 * @param {object} [o]
 * @param {string} [o.base='data/tuning/'] directory (URL or path prefix)
 * @param {(path:string)=>Promise<object>} [o.readJson] reader; Node tests pass an fs-based one
 * @param {object} [o.options] { difficulty, pitchType, aftertouch }
 * @returns {Promise<object>} T
 */
export async function loadTuning({ base = 'data/tuning/', readJson = fetchJson, options = {} } = {}) {
  const parts = await Promise.all(TUNING_FILES.map((n) => readJson(`${base}${n}.json`)));
  const T = {};
  TUNING_FILES.forEach((n, i) => { T[n] = parts[i]; });
  return applyOptions(T, options);
}

/**
 * Build T from already-parsed objects (tests, tools, network setup).
 * Missing files become {}.
 */
export function makeTuning(raw, options = {}) {
  const T = {};
  for (const n of TUNING_FILES) T[n] = raw[n] ?? {};
  return applyOptions(T, options);
}

/**
 * Resolve the option overrides into T (idempotent; call again after changing
 * an option or after the dev overlay edits a table). Unknown option values
 * throw so typos surface immediately.
 */
export function applyOptions(T, options = {}) {
  const prev = T.options ?? {};
  const opt = { ...DEFAULT_OPTIONS, difficulty: T.ai?.difficulty ?? DEFAULT_OPTIONS.difficulty,
    pitchType: T.gameplay?.pitchType ?? DEFAULT_OPTIONS.pitchType, ...prev, ...options };
  T.options = opt;
  if (T.ai?.levels) {
    const lv = T.ai.levels[opt.difficulty];
    if (!lv) throw new Error(`tuning: unknown difficulty '${opt.difficulty}'`);
    T.ai.level = lv;
  }
  if (T.gameplay?.pitchTypes) {
    const s = T.gameplay.pitchTypes[opt.pitchType];
    if (!s) throw new Error(`tuning: unknown pitch type '${opt.pitchType}'`);
    T.gameplay.surface = s;
  }
  const at = T.gameplay?.aftertouch;
  if (at?.optionMul) {
    const m = at.optionMul[opt.aftertouch];
    if (typeof m !== 'number') throw new Error(`tuning: unknown aftertouch option '${opt.aftertouch}'`);
    at.mul = m;
  }
  return T;
}

/**
 * Deep-merge `src` into `dst` (objects merge, arrays and scalars replace).
 * For overrides such as data/tuning patches from the dev overlay or a test.
 */
export function deepMerge(dst, src) {
  for (const k in src) {
    const s = src[k], d = dst[k];
    if (s && typeof s === 'object' && !Array.isArray(s) && d && typeof d === 'object' && !Array.isArray(d)) deepMerge(d, s);
    else dst[k] = Array.isArray(s) ? s.slice() : s;
  }
  return dst;
}

/** Read a dotted path, e.g. get(T, 'gameplay.ball.gravity_mps2'). */
export function get(T, path) {
  let v = T;
  for (const k of path.split('.')) { if (v == null) return undefined; v = v[k]; }
  return v;
}
/** Write a dotted path (dev overlay). Re-run applyOptions if an option table changed. */
export function set(T, path, value) {
  const ks = path.split('.'); let o = T;
  for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]] ??= {};
  o[ks[ks.length - 1]] = value;
  return T;
}

/**
 * List every numeric leaf as [path, value] (skips "_" doc keys and resolved
 * views). Used by the dev overlay to build sliders and by tests to check that
 * every number is finite.
 */
export function numericLeaves(T, prefix = '', out = []) {
  for (const k in T) {
    if (k.startsWith('_') || (prefix === '' && k === 'options')) continue;
    if (k === 'level' || k === 'surface') continue;
    const v = T[k], p = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'number') out.push([p, v]);
    else if (Array.isArray(v)) v.forEach((x, i) => { if (typeof x === 'number') out.push([`${p}.${i}`, x]); else if (x && typeof x === 'object') numericLeaves(x, `${p}.${i}`, out); });
    else if (v && typeof v === 'object') numericLeaves(v, p, out);
  }
  return out;
}
