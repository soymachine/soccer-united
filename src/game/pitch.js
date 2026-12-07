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
// Projection (oblique cabinet orthographic, §2.2)
// ---------------------------------------------------------------------------
export const SX = 481 / 68;    // px per m across        (7.0735)
export const SY = 554 / 105;   // px per m along          (5.2762) — unchanged by D-ORC-4
export const SZ = 7.2;         // px per m of height (drawn straight up)
export const RIG_PX_M = 0.14;  // 1 rig px = 0.14 m (§2.2, §4.6)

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
export const WIDTH = 68;            // m, touchline to touchline
export const LENGTH = 110;          // m, goal line to goal line (D-ORC-4; FIFA max)
export const CX = WIDTH / 2;        // 34 m, centre x
export const CY = LENGTH / 2;       // 55 m, halfway line
export const CENTRE_CIRCLE_R = 9.15; // m (rules: kick-off / wall distance)

export const PENALTY_BOX = { width: 40.3, depth: 16.5 };   // m
export const GOAL_AREA = { width: 17.7, depth: 5.5 };      // m (ref draws it 0.6 m narrower than real)
export const PENALTY_SPOT_DIST = 11;                       // m from goal line
export const CORNER_ARC_R = 1;                             // m

/**
 * Goal geometry (D5): exaggerated ×1.37 arcade goal, shared by physics and
 * rendering. halfWidth is from the centre to the INNER post face.
 */
export const GOAL = {
  halfWidth: 5.0,        // m → mouth 10.0 m between inner post faces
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
export const PX = {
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
};
/** Mirror a bottom-half world-px y to the top half. */
export const mirrorPxY = (py) => PX.length - py;

// ---------------------------------------------------------------------------
// Derived metric boxes (computed once; plain numbers)
// ---------------------------------------------------------------------------
const BOX_X0 = CX - PENALTY_BOX.width / 2, BOX_X1 = CX + PENALTY_BOX.width / 2;
const GA_X0 = CX - GOAL_AREA.width / 2, GA_X1 = CX + GOAL_AREA.width / 2;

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

/** Bundle for consumers that prefer one import. */
export const PITCH = Object.freeze({
  SX, SY, SZ, RIG_PX_M, WIDTH, LENGTH, CX, CY, CENTRE_CIRCLE_R, PENALTY_BOX, GOAL_AREA,
  PENALTY_SPOT_DIST, CORNER_ARC_R, GOAL, PX,
  BOX: { x0: BOX_X0, x1: BOX_X1 }, GA: { x0: GA_X0, x1: GA_X1 },
});
