// ratings.mjs — U17/M1 rating heuristic for manager-mode players (pure functions; documented in
// docs/research/manager-M1-data.md §4 and DECISIONS D-U17-M1-4). Scale = the game's 1..10 attributes
// (src/game/teams.js / data/teams.json): speed shooting passing tackling keeping endurance positioning vision heading dribbling.
//
//   overall O (real players) = clamp(2.4 + 5.6 · q · LF, 2, 9)   (calibrated so a title-winning club's best ten ≈ the
//                              tier-1 national teams of data/teams.json, ≈ 6.5–7 outfield mean)
//     q  = 0.34·capsNow + 0.26·regularity + 0.22·clubLevel + 0.18·ageCurve        (each term 0..1)
//     capsNow    = log(1 + caps·f) / log(91), f = clamp((age − 20)/12, 0.15, 1)  (career caps are post-1990 totals:
//                  only the share a player of that age had plausibly earned counts for the current level)
//     regularity = season league apps / league games, else spell apps per season / 30, else 0.4
//     clubLevel  = 1 − (finalPos − 1)/(clubs − 1)
//     ageCurve   = 0.2 (≤17) … 1 (24–30) … 0.6 (≥35)
//     LF         = league factor (ita 1.00, ger 0.97, esp 0.97, eng 0.95, fra 0.94)
//   potential  = O for age ≥ 27; younger: O + 0.35·(24 − age)⁺ + 3·(capsTotal − capsNow), clamp ≤ 10
//   attributes = O + position profile offset + goals/height/age adjustments + seeded noise (±0.8), clamp 1..10
// Manual overrides (tools/data/manager/rating-overrides.json, keyed by Wikidata id) replace O, potential or single attributes.
import { rng32, fnv1a } from './names.mjs';

export const ATTRS = ['speed', 'shooting', 'passing', 'tackling', 'keeping', 'endurance', 'positioning', 'vision', 'heading', 'dribbling'];
export const LEAGUE_FACTOR = { ita1: 1.0, ger1: 0.97, esp1: 0.97, eng1: 0.95, fra1: 0.94 };

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function ageCurve(age) {
  if (age == null) return 0.85;
  const T = { 17: 0.2, 18: 0.35, 19: 0.45, 20: 0.55, 21: 0.65, 22: 0.75, 23: 0.85, 31: 0.95, 32: 0.9, 33: 0.8, 34: 0.7 };
  if (age <= 17) return 0.2;
  if (age >= 35) return 0.6;
  return T[age] ?? 1;
}

export function capsScore(caps, age) {
  const f = clamp(((age ?? 27) - 20) / 12, 0.15, 1);
  const now = Math.min(1, Math.log1p((caps ?? 0) * f) / Math.log1p(90));
  const total = Math.min(1, Math.log1p(caps ?? 0) / Math.log1p(90));
  return { now, total };
}

/** Regularity 0..1 from season apps (preferred) or the spell's apps per season. */
export function regularity({ seasonApps, leagueGames = 38, spellApps, spellFrom, spellTo }) {
  if (Number.isFinite(seasonApps)) return clamp(seasonApps / leagueGames, 0, 1);
  if (Number.isFinite(spellApps) && Number.isFinite(spellFrom)) {
    const seasons = Math.max(1, (spellTo ?? spellFrom + 1) - spellFrom);
    return clamp(spellApps / seasons / 30, 0, 1);
  }
  return 0.4;
}

/** U65 (owner: "the best stand out more"): above 7 the levels spread out, so the good players leave the top to the very best (9 stays 9, 8 → 7.8). */
export function spread(O) { const x = Math.max(0, (O - 7) / 2); return O <= 7 ? O : 7 + 2 * (0.55 * x + 0.45 * x * x); }

/** Overall level 1..10 (float) for a real player. */
export function overallReal({ age, caps, reg, clubLevel, lf = 0.95 }) {
  const c = capsScore(caps, age);
  const q = 0.34 * c.now + 0.26 * reg + 0.22 * clubLevel + 0.18 * ageCurve(age);
  return clamp(2.4 + 5.6 * q * lf, 2, 9);
}

export function potentialOf(O, age, caps) {
  if (age == null || age >= 27) return Math.round(10 * clamp(O, 1, 10)) / 10;
  const c = capsScore(caps, age);
  return Math.round(10 * clamp(O + 0.35 * Math.max(0, 24 - age) + 3 * (c.total - c.now), O, 10)) / 10;
}

const PROFILE = {
  GK: { speed: -1.5, shooting: -3, passing: -2, tackling: -3, keeping: 1, endurance: -0.5, positioning: 0.5, vision: -2.5, heading: -3, dribbling: -3 },
  DF: { speed: 0, shooting: -2, passing: -0.5, tackling: 1.5, keeping: -9, endurance: 0.5, positioning: 1, vision: -1, heading: 1, dribbling: -1.5 },
  MF: { speed: 0, shooting: -0.3, passing: 1.2, tackling: 0, keeping: -9, endurance: 1, positioning: 0, vision: 1, heading: -1, dribbling: 0.3 },
  FW: { speed: 1, shooting: 1.5, passing: -0.5, tackling: -2.5, keeping: -9, endurance: -0.3, positioning: 1, vision: -0.5, heading: 0.3, dribbling: 0.8 },
};

/**
 * Ten attributes from overall O and position. `seedKey` makes the noise deterministic.
 * opts: { goalsPerGame, heightCm, age }
 */
export function attrsFrom(O, pos, seedKey, { goalsPerGame = null, heightCm = null, age = null } = {}) {
  const r = rng32(fnv1a(`attrs:${seedKey}`));
  O = spread(O);
  const prof = PROFILE[pos] ?? PROFILE.MF;
  const out = {};
  for (const k of ATTRS) {
    let v = O + prof[k] + (r() - 0.5) * 1.6;
    if (k === 'shooting' && goalsPerGame != null && (pos === 'FW' || pos === 'MF')) v += clamp((goalsPerGame - (pos === 'FW' ? 0.3 : 0.12)) * 4, -1.5, 1.5);
    if (k === 'heading' && heightCm) v += clamp((heightCm - 180) / 6, -1.5, 1.5);
    if (k === 'speed' && age != null) v += age > 28 ? -0.2 * (age - 28) : age < 23 ? 0.3 : 0;
    if (k === 'endurance' && age != null && age > 30) v -= 0.25 * (age - 30);
    out[k] = Math.round(10 * clamp(v, 1, 10)) / 10;   // U65: one decimal (shown x10: 1-100)
  }
  if (pos === 'GK') {
    out.shooting = Math.min(out.shooting, 4); out.tackling = Math.min(out.tackling, 5);
    out.heading = 3; out.dribbling = 3;
  } else out.keeping = 1;
  return out;
}

/** Position-weighted overall of named attributes (src/game/manager/squad.js playerOvr). */
export function ovrOfAttrs(a, pos) {
  if (pos === 'GK') return 0.7 * a.keeping + 0.3 * a.positioning;
  if (pos === 'DF') return 0.4 * a.tackling + 0.3 * a.positioning + 0.15 * a.heading + 0.15 * a.speed;
  if (pos === 'FW') return 0.4 * a.shooting + 0.25 * a.dribbling + 0.2 * a.speed + 0.15 * a.heading;
  return 0.35 * a.passing + 0.25 * a.vision + 0.15 * a.dribbling + 0.1 * a.tackling + 0.15 * a.endurance;
}
/** U65: the potential on the scale of the overall the game shows: his overall + the room the heuristic leaves above O. */
export function potentialShown(a, pos, room) { const o = ovrOfAttrs(a, pos); return Math.round(10 * clamp(o + Math.max(0, room), o, 10)) / 10; }

/** Mean of the attributes that matter for the position (for reports and tests). */
export function attrMean(a, pos) {
  const keys = pos === 'GK' ? ['keeping', 'positioning', 'speed', 'endurance'] : ATTRS.filter((k) => k !== 'keeping');
  return keys.reduce((s, k) => s + a[k], 0) / keys.length;
}

/** Apply a manual override record { overall?, potential?, attrs? } (attrs win last). */
export function applyOverride(p, ov, seedKey, opts) {
  if (!ov) return p;
  if (ov.overall != null) { p.attrs = attrsFrom(ov.overall, p.pos, seedKey, opts); p.potential = Math.max(p.potential, ov.overall); }
  if (ov.potential != null) p.potential = ov.potential;
  if (ov.attrs) Object.assign(p.attrs, ov.attrs);
  return p;
}
