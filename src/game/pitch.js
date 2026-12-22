// pitch.js — locked pitch, goal and projection constants (SYNTHESIS §2.2–§2.4,
// DECISIONS D4–D6) in world metres AND world pixels, plus area tests.
//
// World frame: x across the pitch from the left touchline (0..68 m),
// y along the pitch from the TOP goal line (0..110 m, increasing down the
// screen), z up. End 0 = top goal (y = 0), end 1 = bottom goal (y = 110).
// Length 110 m / 580 px per D-ORC-4 (D-S1-2): SY stays 554/105 px/m.
//
// World px: origin = top-left line pixel (left touchline ∩ top goal line);
// the pitch is 481 × 580 world px between line pixels. Every metric constant
// below rounds to exactly the locked pixel in PX (tests/pitch.test.mjs).
//
// Everything here is [LOCK]; change only through a DECISIONS entry.

// ---------------------------------------------------------------------------
// Scale profiles (U1, D-U1-1). The LEGACY profile is the locked B1–B3 look
// (ref scene, style regression tests): 68 × 110 m, SX/SY/SZ below, PX table.
// The DEFAULT profile (owner feedback U1) multiplies the render scale (px per
// metre on every axis: characters, ball, goals, flags, shadows) by
// worldScale = 1.5 and the pitch in metres by pitchScale = 3/2 (U10; was 4/3
// = ×2 in px; markings, goal and ball keep their real size in metres).
// Values are mirrored in data/tuning/render.json worldScale and
// data/tuning/gameplay.json pitchScale; main.js applies them with
// setProfile(profileFromTuning(T)) before any scene is created.
//
// Every export below is a LIVE binding (`export let`): importers read the
// current profile at call time. Code that derives values once (renderer
// passes at creation, projection KEY range) must be created after
// setProfile or listen with onProfile(fn). The sim reads WIDTH/LENGTH/CX/CY
// per call, so host and guest agree as long as both load the same tuning.
// ---------------------------------------------------------------------------
export const PROFILES = Object.freeze({
  legacy: Object.freeze({ name: 'legacy', worldScale: 1, pitchScale: 1 }),
  default: Object.freeze({ name: 'default', worldScale: 1.5, pitchScale: 3 / 2, playerScale: 1.3 }),   // U10: pitch 4/3 → 3/2 (owner: "make the pitch bigger")
});
const BASE_SX = 481 / 68, BASE_SY = 554 / 105, BASE_SZ = 7.2;

// ---------------------------------------------------------------------------
// Projection (oblique cabinet orthographic, §2.2)
// ---------------------------------------------------------------------------
export let SX = BASE_SX;       // px per m across        (legacy 7.0735, default 10.610)
export let SY = BASE_SY;       // px per m along          (legacy 5.2762 — unchanged by D-ORC-4; default 7.9143)
export let SZ = BASE_SZ;       // px per m of height (drawn straight up; legacy 7.2, default 10.8)
export const RIG_PX_M = 0.14;  // 1 rig px = 0.14 m (§2.2, §4.6); drawn at WORLD_SCALE screen px
/** Render scale of the active profile (screen px per legacy px): 1 legacy, 1.5 default. */
export let WORLD_SCALE = 1;
/** Pitch scale of the active profile (metres per legacy metre, pitch only): 1 legacy, 3/2 default (U10; 4/3 before). */
export let PITCH_SCALE = 1;
/**
 * U8 (owner: "players 30 % bigger"): figure scale on top of WORLD_SCALE (characters, their
 * shadows and the control marker only; ball, goals, pitch and the sim are unchanged). 1 legacy.
 */
export let PLAYER_SCALE = 1;
/** Active profile { name, worldScale, pitchScale, playerScale }. */
export let PROFILE = PROFILES.legacy;

/** World metres → world px. Writes [px, py] into out. */
export function worldToPx(x, y, z, out = [0, 0]) { out[0] = SX * x; out[1] = SY * y - SZ * z; return out; }
/**
 * Pixel column/row that a world metric position falls on: round(S·v). This
 * is the convention that maps every metric constant onto the locked PX table
 * (e.g. box side 13.85 m → 97.97 → column 98).
 */
export const pxCol = (x) => Math.round(SX * x);
export const pxRow = (y) => Math.round(SY * y);
/** Depth key (nearer to the viewer = larger): SZ·y + SY·z (§2.2). */
export function depthKey(y, z) { return SZ * y + SY * z; }

// ---------------------------------------------------------------------------
// Pitch in metres
// ---------------------------------------------------------------------------
export let WIDTH = 68;              // m, touchline to touchline (legacy 68; default 90.67)
export let LENGTH = 110;            // m, goal line to goal line (D-ORC-4; legacy 110; default 146.57)
export let CX = WIDTH / 2;          // centre x
export let CY = LENGTH / 2;         // halfway line
export const CENTRE_CIRCLE_R = 9.15; // m (rules: kick-off / wall distance)

export const PENALTY_BOX = { width: 40.3, depth: 16.5 };   // m
export const GOAL_AREA = { width: 17.7, depth: 5.5 };      // m (ref draws it 0.6 m narrower than real)
export const PENALTY_SPOT_DIST = 11;                       // m from goal line
export const CORNER_ARC_R = 1;                             // m

/**
 * Goal geometry (D5): exaggerated ×1.37 arcade goal, shared by physics and
 * rendering. halfWidth is from the centre to the INNER post face.
 */
const LEGACY_GOAL = Object.freeze({ halfWidth: 5.0, crossbarZ: 2.5, depth: 1.7, backBarZ: 1.65 });
/** U65 (owner: "the goal 20 % bigger"), U66 ("somewhat bigger" still: 1.2 → 1.32): size of the goal on top of the legacy one (width, height, depth) in every non-legacy profile. */
export const GOAL_SCALE = 1.32;
/** U65: the advertising boards behind each goal line (engine/render/boards.js; U66: 1 → 1.85 m, room for a mark and big letters): metres from the line, height, thickness of the top edge (px). */
export const BOARDS = Object.freeze({ dist_m: 5, height_m: 1.85, cap_px: 1 });
export const GOAL = {
  halfWidth: 5.0,        // m → mouth 10.0 m between inner post faces (legacy; ×GOAL_SCALE in the game: 13.2 m × 3.3 m)
  postRadius: 0.06,      // m (posts and bar are capsules, §4.8)
  crossbarZ: 2.5,        // m, crossbar height (18 px)
  depth: 1.7,            // m behind the goal line to the back bar
  backBarZ: 1.65,        // m [?] back top bar height (refcompare-calibrated)
};

// ---------------------------------------------------------------------------
// The same features in world px (§2.3 table). Bottom half; the top half
// mirrors with y' = 580 − y. Arc centre x = 241 is deliberately 0.5 px off
// the box centre (240.5), as in the ref.
// ---------------------------------------------------------------------------
const LEGACY_PX = Object.freeze({
  width: 481, length: 580, halfway: 290,
  centreSpot: [241, 290],
  centreCircle: { cx: 241, cy: 290, rx: 63.5, ry: 50 },   // rx 63.5 reproduces the ref D-arc runs exactly (S1, D-S1-1)
  penaltyBox: { x0: 98, x1: 383, y0: 493 },                 // bottom box: sides x0/x1 for y y0..580
  goalArea: { x0: 178, x1: 303, y0: 551 },
  penaltySpot: [241, 522],
  dArc: { cx: 241, cy: 522, rx: 63.5, ry: 50, yMax: 492 },  // drawn only where y < 493
  cornerArc: { rx: 7, ry: 5 },
  posts: [205, 276],                                        // post columns (mouth 72 px incl.)
  crossbarHeight: 18,                                       // px above the goal line
  grassTileOffset: [7, 43],                                 // idx = TILE64[(py+43)&63][(px+7)&15]; phase anchored to the bottom goal line (≡ 5 − 26, D-S1-2)
  refFrameOrigin: [73, 341],                                // ref screen (0,0) = world px (73,341)
});
/** World-px table of the active profile (LEGACY_PX for the legacy profile, else buildPX()). */
export let PX = LEGACY_PX;
/** Mirror a bottom-half world-px y to the top half. */
export const mirrorPxY = (py) => PX.length - py;

// ---------------------------------------------------------------------------
// Derived metric boxes (computed once; plain numbers)
// ---------------------------------------------------------------------------
let BOX_X0 = CX - PENALTY_BOX.width / 2, BOX_X1 = CX + PENALTY_BOX.width / 2;
let GA_X0 = CX - GOAL_AREA.width / 2, GA_X1 = CX + GOAL_AREA.width / 2;

/**
 * World-px table for a non-legacy profile, with the same conventions as the
 * locked table (a metric value falls on round(S·v); bottom half, the top half
 * mirrors y' = length − y). The pitch is snapped to an even number of px each
 * way (WIDTH/LENGTH are then re-derived from it) so both halves mirror exactly.
 * Hand-fitted legacy values (centre-circle/D radii 63.5 × 50 px, corner arc
 * 7 × 5 px) scale with worldScale; markings keep their real size in metres.
 */
function buildPX(ws) {
  const width = 2 * Math.round(SX * WIDTH / 2);
  const length = 2 * Math.round(SY * LENGTH / 2);
  const cx = width / 2, half = length / 2;
  const col = (x) => Math.round(SX * x);
  const boxY0 = length - Math.round(SY * PENALTY_BOX.depth);
  const spotY = length - Math.round(SY * PENALTY_SPOT_DIST);
  const rx = 63.5 * ws, ry = Math.round(50 * ws);
  return Object.freeze({
    width, length, halfway: half,
    centreSpot: [cx, half],
    centreCircle: { cx, cy: half, rx, ry },
    penaltyBox: { x0: col(CX - PENALTY_BOX.width / 2), x1: col(CX + PENALTY_BOX.width / 2), y0: boxY0 },
    goalArea: { x0: col(CX - GOAL_AREA.width / 2), x1: col(CX + GOAL_AREA.width / 2), y0: length - Math.round(SY * GOAL_AREA.depth) },
    penaltySpot: [cx, spotY],
    dArc: { cx, cy: spotY, rx, ry, yMax: boxY0 - 1 },
    cornerArc: { rx: Math.round(7 * ws), ry: Math.round(5 * ws) },
    posts: [col(CX - GOAL.halfWidth - GOAL.postRadius), col(CX + GOAL.halfWidth + GOAL.postRadius)],
    crossbarHeight: Math.round(SZ * GOAL.crossbarZ),
    // TILE64 is NOT scaled (D-U1-2): 1-px grain like the 1-px lines; mowing-band phase
    // stays anchored to the bottom goal line ((length + oy) & 63 = 47 as in the lock).
    grassTileOffset: [LEGACY_PX.grassTileOffset[0], (((47 - length) % 64) + 64) % 64],
    refFrameOrigin: [Math.round(cx - 160), Math.round(length - 239)],
  });
}

const listeners = [];
/**
 * Select the scale profile: 'legacy' | 'default' | { worldScale, pitchScale, name? }.
 * Recomputes every live export and calls onProfile listeners. Returns PROFILE.
 */
export function setProfile(p = 'default') {
  const src = typeof p === 'string' ? PROFILES[p] : p;
  if (!src) throw new Error(`pitch: unknown profile ${p}`);
  const ws = +src.worldScale || 1, ps = +src.pitchScale || 1;
  const legacy = ws === 1 && ps === 1;
  const pl = legacy ? 1 : (+src.playerScale || 1);
  PROFILE = Object.freeze({ name: src.name || (legacy ? 'legacy' : 'custom'), worldScale: ws, pitchScale: ps, playerScale: pl });
  WORLD_SCALE = ws; PITCH_SCALE = ps; PLAYER_SCALE = pl;
  SX = BASE_SX * ws; SY = BASE_SY * ws; SZ = BASE_SZ * ws;
  WIDTH = 68 * ps; LENGTH = 110 * ps;
  for (const k of Object.keys(LEGACY_GOAL)) GOAL[k] = Math.round(LEGACY_GOAL[k] * (legacy ? 1 : GOAL_SCALE) * 1000) / 1000;   // U65
  CX = WIDTH / 2; CY = LENGTH / 2;
  if (legacy) PX = LEGACY_PX;
  else {
    PX = buildPX(ws);
    WIDTH = PX.width / SX; LENGTH = PX.length / SY; CX = WIDTH / 2; CY = LENGTH / 2;
  }
  BOX_X0 = CX - PENALTY_BOX.width / 2; BOX_X1 = CX + PENALTY_BOX.width / 2;
  GA_X0 = CX - GOAL_AREA.width / 2; GA_X1 = CX + GOAL_AREA.width / 2;
  PITCH = bundle();
  for (const fn of listeners) fn(PROFILE);
  return PROFILE;
}
// ---------------------------------------------------------------------------
// Pitch-size presets (U2, D-U2-game-0/1): the pitch in metres is 68 × 110 ×
// pitchScale; players, ball, goals and markings keep their size. The upper
// bound comes from the net codec (U15: positions −48..464 m at 1/128 m, codec.js
// qPos; was −32..224 at 1/256): LENGTH ≤ 215 m leaves ≥ 200 m beyond the far goal line.
// ---------------------------------------------------------------------------
export const PITCH_SCALE_MIN = 1, PITCH_SCALE_MAX = 1.95;
export const PITCH_PRESETS = Object.freeze([
  Object.freeze({ id: 'classic', label: 'CLASSIC', pitchScale: 1 }),
  Object.freeze({ id: 'medium', label: 'MEDIUM', pitchScale: 7 / 6 }),
  Object.freeze({ id: 'large', label: 'LARGE', pitchScale: 4 / 3 }),
  Object.freeze({ id: 'huge', label: 'HUGE', pitchScale: 1.95 }),   // U15 (owner: HUGE 30 % bigger): 3/2 → 1.95
]);
export const DEFAULT_PITCH_PRESET = 'huge';   // U10 (owner: "make the pitch bigger"): was 'large' 4/3; 3/2 is the codec bound
/** Clamp a requested pitch scale to [PITCH_SCALE_MIN, PITCH_SCALE_MAX]; non-numbers → the default preset's. */
export function clampPitchScale(ps) {
  const v = +ps;
  if (!Number.isFinite(v) || v <= 0) return PROFILES.default.pitchScale;
  return v < PITCH_SCALE_MIN ? PITCH_SCALE_MIN : v > PITCH_SCALE_MAX ? PITCH_SCALE_MAX : v;
}
/** Preset by id (unknown → the default preset) or by scale (→ the nearest preset). */
export function pitchPreset(idOrScale) {
  if (typeof idOrScale === 'number') {
    let best = PITCH_PRESETS[0];
    for (const p of PITCH_PRESETS) if (Math.abs(p.pitchScale - idOrScale) < Math.abs(best.pitchScale - idOrScale)) best = p;
    return best;
  }
  for (const p of PITCH_PRESETS) if (p.id === idOrScale) return p;
  for (const p of PITCH_PRESETS) if (p.id === DEFAULT_PITCH_PRESET) return p;
  return PITCH_PRESETS[2];
}
/**
 * Change only the pitch size (the render scale stays). No-op when unchanged
 * (listeners are not called); else as setProfile. Returns PROFILE.
 */
export function setPitchScale(ps) {
  const v = clampPitchScale(ps);
  if (v === PITCH_SCALE) return PROFILE;
  const ws = WORLD_SCALE;
  const named = ws === PROFILES.default.worldScale && v === PROFILES.default.pitchScale && PLAYER_SCALE === PROFILES.default.playerScale ? PROFILES.default
    : ws === 1 && v === 1 ? PROFILES.legacy : { name: 'custom', worldScale: ws, pitchScale: v, playerScale: PLAYER_SCALE };
  return setProfile(named);
}
/** Call fn(PROFILE) now and after every setProfile (derived caches, e.g. projection KEY range). */
export function onProfile(fn) { listeners.push(fn); fn(PROFILE); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; }
/**
 * Profile from loaded tuning: render.worldScale × gameplay.pitchScale
 * (defaults = PROFILES.default). legacy = true → the locked B1–B3 profile.
 */
export function profileFromTuning(T, legacy = false) {
  if (legacy) return PROFILES.legacy;
  const ws = T?.render?.worldScale ?? PROFILES.default.worldScale;
  const ps = T?.gameplay?.pitchScale ?? PROFILES.default.pitchScale;
  const pl = T?.render?.playerScale ?? PROFILES.default.playerScale;
  const isDef = ws === PROFILES.default.worldScale && ps === PROFILES.default.pitchScale && pl === PROFILES.default.playerScale;
  return isDef ? PROFILES.default : { name: 'custom', worldScale: ws, pitchScale: ps, playerScale: pl };
}

/** y of the goal line for an end (0 = top, 1 = bottom). */
export const goalLineY = (end) => (end === 0 ? 0 : LENGTH);
/** Direction from the goal line into the pitch for an end: +1 for top, −1 for bottom. */
export const intoPitch = (end) => (end === 0 ? 1 : -1);
/** Penalty spot position [x, y] in metres. */
export function penaltySpot(end, out = [0, 0]) {
  out[0] = CX; out[1] = end === 0 ? PENALTY_SPOT_DIST : LENGTH - PENALTY_SPOT_DIST; return out;
}
/** Corner position (side 0 = left, 1 = right) for an end, in metres. */
export function corner(end, side, out = [0, 0]) { out[0] = side === 0 ? 0 : WIDTH; out[1] = goalLineY(end); return out; }
/** Goal-kick spot: front corner of the goal area on the given side. */
export function goalKickSpot(end, side, out = [0, 0]) {
  out[0] = side === 0 ? GA_X0 : GA_X1;
  out[1] = end === 0 ? GOAL_AREA.depth : LENGTH - GOAL_AREA.depth; return out;
}

/**
 * Which end a team defends. Team 0 defends the bottom goal (end 1, as in the
 * ref frame) in half 1; ends switch every half (halves 2/4 swapped, extra
 * time continues the pattern).
 */
export function defendedEnd(team, half) { return ((team + (half - 1)) & 1) === 0 ? 1 : 0; }
/** The end a team attacks. */
export function attackedEnd(team, half) { return 1 - defendedEnd(team, half); }
/** Attack direction along y: −1 = toward the top goal, +1 = toward the bottom. */
export function attackDirY(team, half) { return attackedEnd(team, half) === 0 ? -1 : 1; }

// ---------------------------------------------------------------------------
// Area tests (metres). Lines belong to the area they bound (IFAB).
// ---------------------------------------------------------------------------
/** Point inside the field of play (incl. lines). */
export function inPitch(x, y) { return x >= 0 && x <= WIDTH && y >= 0 && y <= LENGTH; }

/** Point inside the penalty box at `end`. */
export function inPenaltyBox(x, y, end) {
  if (x < BOX_X0 || x > BOX_X1) return false;
  return end === 0 ? y >= 0 && y <= PENALTY_BOX.depth : y <= LENGTH && y >= LENGTH - PENALTY_BOX.depth;
}
/** inPenaltyBox for an object with x, y (a player or the ball): no double crosses the call (B3/sim-alloc-balance). */
export function objInPenaltyBox(o, end) {
  const x = o.x, y = o.y;
  if (x < BOX_X0 || x > BOX_X1) return false;
  return end === 0 ? y >= 0 && y <= PENALTY_BOX.depth : y <= LENGTH && y >= LENGTH - PENALTY_BOX.depth;
}
/** Point inside the goal area at `end`. */
export function inGoalArea(x, y, end) {
  if (x < GA_X0 || x > GA_X1) return false;
  return end === 0 ? y >= 0 && y <= GOAL_AREA.depth : y <= LENGTH && y >= LENGTH - GOAL_AREA.depth;
}
/** Which half a point is in: 0 = top half, 1 = bottom half. */
export const halfOf = (y) => (y < CY ? 0 : 1);

/**
 * Whole ball beyond a boundary line (§3.5: decided only when the WHOLE ball
 * is out). Returns 'side' | 'end0' | 'end1' | null. r = ball radius (m).
 */
export function ballOut(x, y, r) {
  if (y < -r) return 'end0';
  if (y > LENGTH + r) return 'end1';
  if (x < -r || x > WIDTH + r) return 'side';
  return null;
}

/**
 * Goal test: whole ball over the goal line of `end`, its centre between the
 * inner post faces and below the crossbar line. (A ball clipping a post or
 * the bar is deflected by physics before it can get here.)
 */
export function isGoal(x, y, z, r, end) {
  const over = end === 0 ? y < -r : y > LENGTH + r;
  return over && Math.abs(x - CX) < GOAL.halfWidth && z < GOAL.crossbarZ;
}

/**
 * Net roof height at a given depth behind the goal line: linear slope from
 * the crossbar (depth 0) to the back bar (depth GOAL.depth).
 */
export function netRoofZ(depth) {
  const t = depth <= 0 ? 0 : depth >= GOAL.depth ? 1 : depth / GOAL.depth;
  return GOAL.crossbarZ + (GOAL.backBarZ - GOAL.crossbarZ) * t;
}
/** Point inside the goal (net) volume at `end`: behind the line, inside posts, under the roof. */
export function inGoalVolume(x, y, z, end) {
  const depth = end === 0 ? -y : y - LENGTH;
  return depth >= 0 && depth <= GOAL.depth && Math.abs(x - CX) <= GOAL.halfWidth && z >= 0 && z <= netRoofZ(depth);
}

/**
 * Post centre positions [x, y] for an end (left, right), metres. The post
 * centre sits postRadius outside the inner face.
 */
export function postCentres(end) {
  const off = GOAL.halfWidth + GOAL.postRadius, y = goalLineY(end);
  return [[CX - off, y], [CX + off, y]];
}

/** Bundle for consumers that prefer one import (rebuilt by setProfile). */
function bundle() {
  return Object.freeze({
    SX, SY, SZ, RIG_PX_M, WORLD_SCALE, PITCH_SCALE, WIDTH, LENGTH, CX, CY, CENTRE_CIRCLE_R, PENALTY_BOX, GOAL_AREA,
    PENALTY_SPOT_DIST, CORNER_ARC_R, GOAL, PX,
    BOX: { x0: BOX_X0, x1: BOX_X1 }, GA: { x0: GA_X0, x1: GA_X1 },
  });
}
export let PITCH = bundle();

// The shipped game runs the DEFAULT profile (U1); legacy consumers (ref scene,
// style tests, fitters) call setProfile('legacy') before creating anything.
setProfile('default');
