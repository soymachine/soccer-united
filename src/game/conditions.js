// conditions.js — U11 match conditions: ground type (surface) + weather + wind.
// Pure and deterministic (no Math.random, no clock): random picks take a u32
// seed (front end: its own seed stream; INTERNATIONAL CUP: cup seed + fixture id).
//
// A match's conditions travel as plain data:
//   setup.conditions = { surface: 'wet', weather: 'rain', windDir: 0..15, windStr: 0..3 }
// createMatch (state.js) turns them into aux.surf / aux.wthr / aux.windX / aux.windY
// (COND_AUX_KEYS: hashed and in the FULL keyframe only when any is non-zero, so
// normal / clear matches hash and encode exactly as before). Physics read the aux
// keys (sim.js syncBall / mover params): per-surface multipliers from
// gameplay.json pitchTypes[surface] (rolling friction, bounce, player top speed /
// acceleration, mud patches), and the wind (m/s² on the airborne ball, stronger
// with height; gameplay.json conditions.wind). Weather is presentation (rain /
// snow particles, palette grade, splashes: game/view/weather.js) except that it
// implies a surface (impliedSurface: rain wets a normal or dry pitch, snowfall
// covers any pitch).
//
//   SURFACES / WEATHERS                ids (index = aux value; append only)
//   normalizeConditions(c)             → { surface, weather, windDir, windStr } (valid, implied surface applied)
//   pickConditions(seed, want?)        → random plausible conditions (want.surface / want.weather fix one side)
//   cupConditions(cupSeed, fixtureId)  → the cup fixture's conditions
//   windVector(dir, str, out)          → [ax, ay] m/s² (exact multiples of 1/64)
//   condAux(c, out) / condOfAux(aux)   ↔ aux numbers
//   condLabel(c)                       → 'HEAVY RAIN - WET PITCH - WIND 2 NE' style text (menus / cup)

import { rand, seedFrom } from '../engine/math/prng.js';

/** Ground types (aux.surf = index). 'hard' is shown as DRY. */
export const SURFACES = Object.freeze(['normal', 'wet', 'snow', 'hard', 'muddy']);
export const SURFACE_NAMES = Object.freeze({ normal: 'NORMAL', wet: 'WET', snow: 'SNOW', hard: 'DRY', muddy: 'MUDDY' });
/** Weather (aux.wthr = index). */
export const WEATHERS = Object.freeze(['clear', 'overcast', 'rain', 'storm', 'snow', 'wind']);
export const WEATHER_NAMES = Object.freeze({ clear: 'CLEAR', overcast: 'CLOUDY', rain: 'RAIN', storm: 'STORM', snow: 'SNOW', wind: 'WINDY' });
/** Wind strength levels: acceleration (m/s²) of the airborne ball at refHeight (gameplay.json conditions.wind). */
export const WIND_LEVELS = Object.freeze([0, 1.0, 1.75, 2.5]);
export const WIND_NAMES = Object.freeze(['', 'BREEZE', 'WIND', 'GALE']);
/** cos of the 16 compass directions (k·22.5°, k = 0 → +x); literal so every engine agrees. */
const COS16 = [1, 0.9238795, 0.7071068, 0.3826834, 0, -0.3826834, -0.7071068, -0.9238795,
  -1, -0.9238795, -0.7071068, -0.3826834, 0, 0.3826834, 0.7071068, 0.9238795];
const sin16 = (k) => COS16[(k + 12) & 15];   // sin(a) = cos(a − 90°)
/** Unit vector [cos, sin] of compass direction k (16 steps, any integer k); no Math.cos (lint). */
export const dir16 = (k) => [COS16[k & 15], sin16(k & 15)];
/** Compass label of a wind direction (world: +x east, +y down-screen = south). */
const COMPASS = ['E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW', 'N', 'NNE', 'NE', 'ENE'];

export const DEFAULT_CONDITIONS = Object.freeze({ surface: 'normal', weather: 'clear', windDir: 0, windStr: 0 });

/** Surface a weather implies: rain / storm wet a normal or dry pitch, snowfall covers any pitch. */
export function impliedSurface(surface, weather) {
  if (weather === 'snow') return 'snow';
  if ((weather === 'rain' || weather === 'storm') && (surface === 'normal' || surface === 'hard')) return 'wet';
  return surface;
}

/** Valid conditions object (unknown ids → normal / clear; wind clamped; the implied surface applied). */
export function normalizeConditions(c) {
  if (!c || typeof c !== 'object') return { ...DEFAULT_CONDITIONS };
  const weather = WEATHERS.includes(c.weather) ? c.weather : 'clear';
  const surface = impliedSurface(SURFACES.includes(c.surface) ? c.surface : 'normal', weather);
  let windStr = Number.isInteger(c.windStr) ? c.windStr : 0;
  windStr = windStr < 0 ? 0 : windStr > 3 ? 3 : windStr;
  const windDir = windStr ? (Number.isInteger(c.windDir) ? c.windDir & 15 : 0) : 0;
  return { surface, weather, windDir, windStr };
}
/** True for normal / clear / no wind (the match plays and looks exactly as before U11). */
export function isDefaultConditions(c) {
  const n = normalizeConditions(c);
  return n.surface === 'normal' && n.weather === 'clear' && n.windStr === 0;
}

/** Wind acceleration vector (m/s², multiples of 1/64: exact in the FULL keyframe and the hash grid). */
export function windVector(dir, str, out = [0, 0]) {
  const s = WIND_LEVELS[str | 0] || 0, k = dir & 15;
  out[0] = Math.round(s * COS16[k] * 64) / 64;
  out[1] = Math.round(s * sin16(k) * 64) / 64;
  if (out[0] === 0) out[0] = 0;               // no −0
  if (out[1] === 0) out[1] = 0;
  return out;
}

/** aux numbers of a conditions object: { surf, wthr, windX, windY }. */
export function condAux(c, out = {}) {
  const n = normalizeConditions(c);
  const w = windVector(n.windDir, n.windStr);
  out.surf = SURFACES.indexOf(n.surface); out.wthr = WEATHERS.indexOf(n.weather);
  out.windX = w[0]; out.windY = w[1];
  return out;
}
/** Conditions read back from aux (presentation: guest views, HUD). */
export function condOfAux(a) {
  const surface = SURFACES[a?.surf | 0] || 'normal', weather = WEATHERS[a?.wthr | 0] || 'clear';
  const wx = a?.windX || 0, wy = a?.windY || 0, m = Math.sqrt(wx * wx + wy * wy);
  let windStr = 0;
  for (let i = 1; i < WIND_LEVELS.length; i++) if (m > (WIND_LEVELS[i - 1] + WIND_LEVELS[i]) / 2) windStr = i;
  let windDir = 0, best = -2;
  if (m > 0) for (let k = 0; k < 16; k++) { const d = (wx * COS16[k] + wy * sin16(k)) / m; if (d > best) { best = d; windDir = k; } }
  return { surface, weather, windDir: windStr ? windDir : 0, windStr };
}

// ---------------------------------------------------------------------------
// Random conditions (plausible combinations)
// ---------------------------------------------------------------------------
/** [surface, weather, weight]: the RANDOM / cup table (weights sum to 100). */
export const COMBOS = Object.freeze([
  ['normal', 'clear', 24], ['normal', 'overcast', 10], ['normal', 'wind', 7],
  ['hard', 'clear', 10], ['hard', 'wind', 4],
  ['wet', 'rain', 13], ['wet', 'storm', 5], ['wet', 'overcast', 5],
  ['snow', 'snow', 8], ['snow', 'clear', 4], ['snow', 'overcast', 2],
  ['muddy', 'rain', 5], ['muddy', 'overcast', 3],
]);

/** Wind strength / direction for a weather from a PRNG holder (two draws). */
function pickWind(h, weather) {
  const r = rand(h), d = (rand(h) * 16) | 0;
  let s = 0;
  if (weather === 'wind') s = r < 0.5 ? 2 : 3;
  else if (weather === 'storm') s = r < 0.6 ? 2 : 3;
  else if (weather === 'snow' || weather === 'rain') s = r < 0.55 ? 0 : 1;
  else s = r < 0.75 ? 0 : 1;
  return [d, s];
}

/**
 * Random plausible conditions from a u32 (or string) seed. want.surface / want.weather
 * ('random' or absent = free) restrict the table to combos with that value; a fixed pair
 * with no combo (e.g. DRY + SNOW) keeps the fixed values (normalizeConditions applies the
 * implied surface).
 */
export function pickConditions(seed, want = null) {
  const h = { rngState: seedFrom(seed) };
  const ws = want?.surface && want.surface !== 'random' ? want.surface : null;
  const ww = want?.weather && want.weather !== 'random' ? want.weather : null;
  const list = COMBOS.filter(([s, w]) => (!ws || s === ws) && (!ww || w === ww));
  let surface = ws || 'normal', weather = ww || 'clear';
  const r = rand(h);
  if (list.length) {
    let tot = 0;
    for (const c of list) tot += c[2];
    let acc = 0;
    for (const c of list) { acc += c[2]; if (r * tot < acc) { surface = c[0]; weather = c[1]; break; } }
  }
  const [windDir, windStr] = pickWind(h, weather);
  return normalizeConditions({ surface, weather, windDir, windStr });
}

/** The conditions of an INTERNATIONAL CUP fixture (pure in the cup seed and the fixture id). */
export function cupConditions(cupSeed, fixtureId) {
  return pickConditions(`${cupSeed >>> 0}:${fixtureId}:cond`);
}

/**
 * Conditions from the OPTIONS choices: surface ∈ SURFACES | 'random', weather ∈ WEATHERS | 'random'.
 * Random parts come from `seed`; a fixed WIND weather gets a random direction and a strong wind.
 */
export function conditionsFromOptions(surface, weather, seed) {
  const s = SURFACES.includes(surface) ? surface : surface === 'random' ? 'random' : 'normal';
  const w = WEATHERS.includes(weather) ? weather : weather === 'random' ? 'random' : 'clear';
  if (s === 'random' || w === 'random') return pickConditions(seed, { surface: s, weather: w });
  const h = { rngState: seedFrom(seed) };
  const [windDir, windStr] = w === 'wind' || w === 'storm' ? pickWind(h, w) : [0, 0];
  return normalizeConditions({ surface: s, weather: w, windDir, windStr });
}

/** Short text for menus / the cup hub, e.g. 'RAIN - WET PITCH - WIND NE'. Empty for the default. */
export function condLabel(c) {
  const n = normalizeConditions(c);
  if (isDefaultConditions(n)) return '';
  const parts = [];
  if (n.weather !== 'clear') parts.push(WEATHER_NAMES[n.weather]);
  parts.push(`${SURFACE_NAMES[n.surface]} PITCH`);
  if (n.windStr) parts.push(`${WIND_NAMES[n.windStr]} ${COMPASS[n.windDir]}`);
  return parts.join(' - ');
}
