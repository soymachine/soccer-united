// zones.js — U66 (D-U66-5..8): the user's own positions. For each formation slot and each of the two PHASES
// (0 WITH THE BALL, 1 WITHOUT IT): a preferred spot, an action zone around it, how strictly he keeps to it
// (freedom) and how hard he runs to be there (effort). docs/design/tactics-zones.md.
//
// State: state.zones[t] = ZN small integers (11 slots × 2 phases × ZF fields), all 0 = nothing drawn = the
// formation decides, bit for bit as before. Fields of a drawn slot-phase (slot frame, metres, + 1 so that 0 = unset):
//   0 x 1..69   the preferred spot, across (own right = +x)       1 d 1..111   metres from the own goal line
//   2 x0  3 x1  4 d0  5 d1   the action zone (same units)          6 freedom    7 effort
// What a spot means: where he stands with the ball on the centre spot. The team moves with the ball from there
// (formations.follow), inside his zone; the team settings (block, line, width) still shift the whole.
//
// Pure except compileZones (writes the typed rows the AI reads; ai/shape.js, ai/roles.js, ai/team.js).

// U67 (D-U67-2): behind them the set plays: 4 kinds × 11 slots × SF fields [x, d, job] (all 0 = not drawn). Their frame is
// the end where the ball is, in REAL metres (the boxes do not grow with the pitch): x − 1 = 0..102 across that team's
// own frame (own right = 102, the middle 51), d − 1 = metres from the goal line. Drawn with the ball on the own
// right; mirrored in the match when it is on the left. job 0 = goes to his spot, 1 = SK.for: takes it / SK.against:
// marks a man, 2 = in the wall (free kick against).
export const PHASES = 2, SLOTS = 11, ZF = 8, ZP = SLOTS * PHASES * ZF, SETS = 4, SF = 3, ZN = ZP + SETS * SLOTS * SF;
export const CK_FOR = 0, CK_AGAINST = 1, FK_FOR = 2, FK_AGAINST = 3, SW = 102, SD = 110;
export const ATT = 0, DEF = 1;
export const FREEDOM = Object.freeze(['NORMAL', 'HOLD', 'ROAM']);
export const EFFORT = Object.freeze(['NORMAL', 'HARD', 'EASY']);
/** Half sizes [across, along] of the zone presets; the last covers the whole pitch. */
export const SIZES = Object.freeze([{ id: 'TIGHT', x: 8, d: 14 }, { id: 'NORMAL', x: 15, d: 28 }, { id: 'WIDE', x: 26, d: 45 }, { id: 'WHOLE', x: 99, d: 199 }]);
const W = 68, D = 110, MINX = 10, MIND = 14;
const clampI = (v, a, b) => { v = Math.round(v); return v < a ? a : v > b ? b : v; };

export const zoneAt = (k, ph) => (k * PHASES + ph) * ZF;
export function emptyZones() { return new Array(ZN).fill(0); }
/** Is any spot or zone drawn? */
export function hasSpots(z) { if (z) for (let i = 0; i < ZP; i += ZF) if (z[i] > 0) return true; return false; }
export const setAt = (kind, k) => ZP + (kind * SLOTS + k) * SF;
export function hasSet(z, kind) { if (z) for (let k = 1; k < SLOTS; k++) if (z[setAt(kind, k)] > 0) return true; return false; }
/** Is anything drawn (spots, zones, set plays)? */
export function hasZones(z) { return hasSpots(z) || hasSet(z, 0) || hasSet(z, 1) || hasSet(z, 2) || hasSet(z, 3); }
/** A drawing of U66 (no set plays yet) gets empty ones; anything else comes back as it is. */
export function upgradeZones(z) { return Array.isArray(z) && z.length === ZP ? z.concat(new Array(ZN - ZP).fill(0)) : z; }
/** { x, d, job } of slot k in a set play, or null. */
export function getSet(z, kind, k) { const o = setAt(kind, k); return z && z[o] > 0 ? { x: z[o] - 1, d: z[o + 1] - 1, job: z[o + 2] } : null; }
/** Write it (inside the pitch); one taker at most; null clears it. */
export function setSet(z, kind, k, v) {
  const o = setAt(kind, k);
  if (!v || k < 1 || k >= SLOTS) { z[o] = z[o + 1] = z[o + 2] = 0; return z; }
  z[o] = clampI(v.x, 1, SW - 1) + 1; z[o + 1] = clampI(v.d, 1, SD) + 1; z[o + 2] = clampI(v.job ?? 0, 0, kind === FK_AGAINST ? 2 : 1);
  if (z[o + 2] === 1 && !(kind & 1)) for (let j = 1; j < SLOTS; j++) { const q = setAt(kind, j); if (j !== k && z[q + 2] === 1) z[q + 2] = 0; }
  return z;
}
/** Array for the state: a valid copy, or zeros. */
export function makeZones(src) { src = upgradeZones(src); const out = emptyZones(); if (validateZones(src)) for (let i = 0; i < ZN; i++) out[i] = src[i]; return out; }

/** { x, d, x0, x1, d0, d1, freedom, effort } of a drawn slot-phase, or null. */
export function getZone(z, k, ph) {
  const o = zoneAt(k, ph);
  if (!z || !(z[o] > 0)) return null;
  return { x: z[o] - 1, d: z[o + 1] - 1, x0: z[o + 2] - 1, x1: z[o + 3] - 1, d0: z[o + 4] - 1, d1: z[o + 5] - 1, freedom: z[o + 6], effort: z[o + 7] };
}
/** Write a slot-phase (normalised: inside the pitch, the zone at least 10 × 14 m and holding the spot); null clears it. */
export function setZone(z, k, ph, v) {
  const o = zoneAt(k, ph);
  if (!v || k < 1 || k >= SLOTS) { for (let i = 0; i < ZF; i++) z[o + i] = 0; return z; }
  const x = clampI(v.x, 2, W - 2), d = clampI(v.d, 5, D - 7);
  let x0 = clampI(Math.min(v.x0, x), 0, W - MINX), x1 = clampI(Math.max(v.x1, x), MINX, W), d0 = clampI(Math.min(v.d0, d), 0, D - MIND), d1 = clampI(Math.max(v.d1, d), MIND, D);
  if (x1 - x0 < MINX) { x0 = clampI(x - MINX / 2, 0, W - MINX); x1 = x0 + MINX; }
  if (d1 - d0 < MIND) { d0 = clampI(d - MIND / 2, 0, D - MIND); d1 = d0 + MIND; }
  z[o] = x + 1; z[o + 1] = d + 1; z[o + 2] = x0 + 1; z[o + 3] = x1 + 1; z[o + 4] = d0 + 1; z[o + 5] = d1 + 1;
  z[o + 6] = clampI(v.freedom ?? 0, 0, 2); z[o + 7] = clampI(v.effort ?? 0, 0, 2);
  return z;
}
export function validateZones(z) {
  if (!Array.isArray(z) || z.length !== ZN) return false;
  for (let kind = 0; kind < SETS; kind++) {
    let takers = 0;
    for (let k = 0; k < SLOTS; k++) {
      const o = setAt(kind, k), x = z[o], d = z[o + 1], j = z[o + 2];
      if (!Number.isInteger(x) || !Number.isInteger(d) || !Number.isInteger(j) || x < 0 || d < 0 || j < 0) return false;
      if (x === 0) { if (d || j) return false; continue; }
      if (k === 0 || x > SW + 1 || d < 1 || d > SD + 1 || j > (kind === FK_AGAINST ? 2 : 1)) return false;
      if (j === 1 && !(kind & 1) && ++takers > 1) return false;
    }
  }
  for (let o = 0; o < ZP; o += ZF) {
    for (let i = 0; i < ZF; i++) if (!Number.isInteger(z[o + i]) || z[o + i] < 0) return false;
    if (z[o] === 0) { for (let i = 1; i < ZF; i++) if (z[o + i] !== 0) return false; continue; }
    if (o < PHASES * ZF) return false;                                // the keeper has none
    if (z[o] > W + 1 || z[o + 1] < 1 || z[o + 1] > D + 1 || z[o + 2] < 1 || z[o + 3] > W + 1 || z[o + 4] < 1 || z[o + 5] > D + 1) return false;
    if (z[o + 2] > z[o] || z[o + 3] < z[o] || z[o + 4] > z[o + 1] || z[o + 5] < z[o + 1] || z[o + 3] - z[o + 2] < MINX || z[o + 5] - z[o + 4] < MIND || z[o + 6] > 2 || z[o + 7] > 2) return false;
  }
  return true;
}

/** The zone of preset size i around (x, d). */
export function sizeRect(i, x, d) { const S = SIZES[i]; return { x0: Math.max(0, x - S.x), x1: Math.min(W, x + S.x), d0: Math.max(0, d - S.d), d1: Math.min(D, d + S.d) }; }
/** Which preset size a zone is (−1 = drawn by hand). */
export function sizeOf(v) {
  for (let i = 0; i < SIZES.length; i++) { const r = sizeRect(i, v.x, v.d); if (Math.abs(r.x0 - v.x0) <= 1 && Math.abs(r.x1 - v.x1) <= 1 && Math.abs(r.d0 - v.d0) <= 1 && Math.abs(r.d1 - v.d1) <= 1) return i; }
  return -1;
}

// ---------------------------------------------------------------- where the formation puts them
/**
 * The spot the formation gives a slot in a phase with the ball on the centre spot (what the board shows until the
 * user draws his own): the AI's own shifts (ai.json formations) on the slot's home, in slot-frame metres.
 */
export function formationSpot(T, slot, ph) {
  const F = T.ai.formations, k = 0.75, ka = 0.8;                   // the shifts in slot-frame metres (ai.json is tuned at 4/3; attackShift grows ×1.5 power, ai/scale.js)
  if (slot.role === 'GK') return { x: slot.x, d: slot.d };
  if (ph === DEF) return { x: Math.round(34 + (slot.x - 34) * F.basculaNarrow), d: Math.round(slot.d - F.defendShift_m * k) };
  const up = slot.role === 'DF' ? F.attackShift_m * F.lineAttackMul : F.attackShift_m + (slot.role === 'FW' ? F.forwardExtra_m : 0);
  return { x: Math.round(34 + (slot.x - 34) * F.attackWidthMul), d: Math.min(D - 7, Math.round(slot.d + up * ka)) };
}
/** The drawn zone, or what the formation does there (auto: true). */
export function zoneOrAuto(T, slots, z, k, ph) {
  const v = getZone(z, k, ph);
  if (v) return v;
  const s = formationSpot(T, slots[k], ph);
  return { ...s, ...sizeRect(2, s.x, s.d), freedom: 0, effort: 0, auto: true };
}

// ---------------------------------------------------------------- whole shapes
const S = (name, note, pts) => Object.freeze({ name, note, pts: Object.freeze(pts) });
/** Shapes for the ten outfield players [x, d] with the ball on the centre spot. */
export const SHAPES = Object.freeze([
  Object.freeze([                                                   // WITH THE BALL
    S('3-2-5', 'BACK THREE, TWO PIVOTS, FIVE IN FRONT', [[17, 34], [34, 32], [51, 34], [26, 49], [42, 49], [5, 74], [20, 71], [34, 76], [48, 71], [63, 74]]),
    S('2-3-5', 'FULL BACKS INSIDE THE MIDFIELD', [[25, 34], [43, 34], [17, 49], [34, 47], [51, 49], [5, 74], [20, 71], [34, 76], [48, 71], [63, 74]]),
    S('3-1-6', 'ALL OUT: SIX AGAINST THEIR LINE', [[17, 37], [34, 35], [51, 37], [34, 51], [4, 74], [17, 72], [28, 77], [40, 77], [51, 72], [64, 74]]),
    S('4-3-3', 'WINGERS HIGH AND WIDE', [[8, 42], [25, 34], [43, 34], [60, 42], [20, 56], [34, 50], [48, 56], [6, 74], [34, 77], [62, 74]]),
    S('4-2-4', 'FOUR UP FRONT, DIRECT', [[9, 40], [25, 34], [43, 34], [59, 40], [26, 51], [42, 51], [6, 72], [27, 76], [41, 76], [62, 72]]),
    S('4-4-2', 'TWO BANKS, TWO STRIKERS', [[8, 42], [25, 34], [43, 34], [60, 42], [7, 63], [25, 53], [43, 53], [61, 63], [27, 75], [41, 75]]),
    S('3-4-3', 'WING BACKS AS WINGERS', [[17, 34], [34, 32], [51, 34], [5, 62], [26, 52], [42, 52], [63, 62], [18, 73], [34, 77], [50, 73]]),
  ]),
  Object.freeze([                                                   // WITHOUT THE BALL
    S('4-4-2', 'TWO COMPACT BANKS OF FOUR', [[12, 32], [27, 30], [41, 30], [56, 32], [10, 44], [26, 42], [42, 42], [58, 44], [28, 56], [40, 56]]),
    S('4-1-4-1', 'ONE SHIELD IN FRONT OF THE BACK FOUR', [[12, 32], [27, 30], [41, 30], [56, 32], [34, 38], [9, 47], [25, 46], [43, 46], [59, 47], [34, 60]]),
    S('4-5-1', 'FIVE ACROSS THE MIDDLE', [[12, 30], [27, 28], [41, 28], [56, 30], [8, 42], [21, 41], [34, 40], [47, 41], [60, 42], [34, 58]]),
    S('5-4-1', 'LOW BLOCK, NO SPACE BEHIND', [[7, 24], [20, 22], [34, 21], [48, 22], [61, 24], [11, 35], [26, 34], [42, 34], [57, 35], [34, 52]]),
    S('5-3-2', 'THREE CENTRE BACKS, TWO OUTLETS', [[7, 28], [20, 25], [34, 24], [48, 25], [61, 28], [19, 39], [34, 37], [49, 39], [27, 57], [41, 57]]),
    S('4-3-3', 'HIGH PRESS WITH THREE', [[12, 38], [27, 36], [41, 36], [56, 38], [20, 50], [34, 48], [48, 50], [13, 66], [34, 69], [55, 66]]),
    S('6-3-1', 'EVERYBODY BACK', [[5, 21], [17, 19], [28, 18], [40, 18], [51, 19], [63, 21], [19, 31], [34, 30], [49, 31], [34, 46]]),
  ]),
]);
/** Cheapest assignment of the ten outfield slots to ten spots (squared metres; depth counts double) → spot index per slot 1..10. */
export function assignSpots(from, pts) {
  const n = 10, full = 1 << n, best = new Float64Array(full).fill(1e18), pick = new Int8Array(full);
  best[0] = 0;
  for (let m = 0; m < full; m++) {
    let k = 0; for (let b = m; b; b &= b - 1) k++;
    if (k >= n || best[m] >= 1e18) continue;
    for (let j = 0; j < n; j++) if (!(m & (1 << j))) {
      const dx = from[k].x - pts[j][0], dd = from[k].d - pts[j][1], c = best[m] + dx * dx + 2 * dd * dd, q = m | (1 << j);
      if (c < best[q]) { best[q] = c; pick[q] = j; }
    }
  }
  const out = new Array(n); let m = full - 1;
  for (let k = n - 1; k >= 0; k--) { out[k] = pick[m]; m ^= 1 << pick[m]; }
  return out;
}
/** Put the team in shape i of phase ph: every slot goes to the spot nearest to where the formation has him. */
export function applyShape(T, slots, z, ph, i) {
  const sh = SHAPES[ph][i], from = slots.slice(1).map((s) => formationSpot(T, s, ph)), a = assignSpots(from, sh.pts);
  for (let k = 1; k < SLOTS; k++) { const [x, d] = sh.pts[a[k - 1]], old = getZone(z, k, ph); setZone(z, k, ph, { x, d, ...sizeRect(1, x, d), freedom: old?.freedom ?? 0, effort: old?.effort ?? 0 }); }
  return z;
}
/** Which shape of phase ph the zones are (−1 none / changed by hand). */
export function shapeOf(z, ph) {
  return SHAPES[ph].findIndex((sh) => { for (let k = 1; k < SLOTS; k++) { const v = getZone(z, k, ph); if (!v || !sh.pts.some((p) => p[0] === v.x && p[1] === v.d)) return false; } return true; });
}
/** The slot that mirrors slot k across the pitch (RW ↔ LW …), or −1. */
export function mirrorSlot(slots, k) {
  const s = slots[k]; let best = -1, bd = 7;
  for (let j = 1; j < SLOTS; j++) if (j !== k && slots[j].role === s.role) { const e = Math.abs(slots[j].x - (W - s.x)) + Math.abs(slots[j].d - s.d); if (e < bd && Math.abs(s.x - 34) > 3) { bd = e; best = j; } }
  return best;
}
export const mirrorZone = (v) => ({ ...v, x: W - v.x, x0: W - v.x1, x1: W - v.x0 });

// ---------------------------------------------------------------- what it costs
/**
 * The consequences of what is drawn, worst first: [{ lv: 2 bad | 1 mind | 0 good, s, k }]. get(k, ph) = zoneOrAuto;
 * endurance(k) 1..10 of the man in slot k; name(k).
 */
export function zoneAdvice({ slots, get, drawn, endurance = () => 6, speed = () => 6, name = (k) => slots[k].tag }) {
  const out = [], add = (lv, s, k = -1) => out.push({ lv, s, k });
  const a = [], d = [];
  for (let k = 1; k < SLOTS; k++) { a[k] = get(k, ATT); d[k] = get(k, DEF); }
  const cnt = (arr, f) => arr.reduce((n, v) => n + (v && f(v) ? 1 : 0), 0);
  // the way back and forth
  const run = [];
  for (let k = 1; k < SLOTS; k++) if (drawn(k)) { const dx = a[k].x - d[k].x, dd = a[k].d - d[k].d, m = Math.sqrt(dx * dx + dd * dd) * 1.5; run.push([m, k]); }
  run.sort((p, q) => q[0] - p[0]);
  for (const [m, k] of run.slice(0, 2)) if (m > 48 && endurance(k) < 7) add(2, `${name(k)}: ${Math.round(m)} M UP AND DOWN EACH TIME, STAMINA ${Math.round(endurance(k) * 10)}. HE WILL TIRE`, k);
    else if (m > 60) add(1, `${name(k)}: ${Math.round(m)} M UP AND DOWN EACH TIME. REST HIM LATE ON`, k);
  // with the ball: who stays behind it
  const back = cnt(a, (v) => v.d <= 44), box = cnt(a, (v) => v.d >= 68), wideL = cnt(a, (v) => v.x < 16 && v.d > 45), wideR = cnt(a, (v) => v.x > 52 && v.d > 45);
  if (back <= 1) add(2, `WITH THE BALL ONLY ${back} STAY${back === 1 ? 'S' : ''} BACK: A LOST BALL IS A GOAL CHANCE`);
  else if (back === 2) add(1, 'WITH THE BALL ONLY 2 STAY BACK: BEWARE OF COUNTERS');
  if (box <= 1) add(1, `ONLY ${box} IN THE LAST THIRD: FEW OPTIONS IN THE BOX`); else if (box >= 5) add(0, `${box} IN THE LAST THIRD: YOU PIN THEIR LINE BACK`);
  if (!wideL) add(1, 'WITH THE BALL NOBODY OPENS THE LEFT'); if (!wideR) add(1, 'WITH THE BALL NOBODY OPENS THE RIGHT');
  // without it
  const low = cnt(d, (v) => v.d <= 36), up = cnt(d, (v) => v.d >= 54), dl = cnt(d, (v) => v.x < 20 && v.d <= 50), dr = cnt(d, (v) => v.x > 48 && v.d <= 50);
  if (!up) add(1, 'NOBODY STAYS UP: NO OUTLET WHEN YOU WIN IT'); else if (up >= 4) add(1, `${up} STAY UP WITHOUT THE BALL: YOU DEFEND WITH ${10 - up}`);
  if (low <= 2) add(2, `WITHOUT THE BALL ONLY ${low} IN THE BACK LINE`); else if (low >= 6) add(0, `${low} IN YOUR LAST THIRD: HARD TO BEAT, FAR FROM GOAL`);
  if (dl < 1) add(2, 'WITHOUT THE BALL YOUR LEFT IS EMPTY'); else if (dl === 1) add(1, 'ONE MAN ALONE DEFENDS YOUR LEFT');
  if (dr < 1) add(2, 'WITHOUT THE BALL YOUR RIGHT IS EMPTY'); else if (dr === 1) add(1, 'ONE MAN ALONE DEFENDS YOUR RIGHT');
  // the back line: flat, and quick enough for its height
  const ln = []; for (let k = 1; k < SLOTS; k++) if (slots[k].role === 'DF') ln.push([d[k].d, k]);
  if (ln.length > 1) {
    const lo = Math.min(...ln.map((v) => v[0])), hi = Math.max(...ln.map((v) => v[0])), avg = ln.reduce((s, v) => s + v[0], 0) / ln.length;
    if (hi - lo > 9) add(1, `YOUR BACK LINE IS ${Math.round((hi - lo) * 1.5)} M DEEP: NO OFFSIDE TRAP`);
    const sp = ln.reduce((s, v) => s + speed(v[1]), 0) / ln.length;
    if (avg >= 36 && sp < 6.5) add(2, `HIGH LINE, SLOW DEFENDERS (PACE ${Math.round(sp * 10)}): SPACE BEHIND`);
  }
  return out.sort((p, q) => q.lv - p.lv);
}

// ---------------------------------------------------------------- the AI's rows
/**
 * Row fields per slot-phase: drawn, X, D, x0, x1, d0, d1 (world m, own frame), freedom, effort, then two flags by phase:
 * line = without the ball he belongs to the back line, with it he stays behind the ball (rest defence);
 * mark = without the ball he marks (a forward drawn back too), with it he attacks (runs, whatever his position).
 */
export const ZC = 11;
export const Z = Object.freeze({ on: 0, x: 1, d: 2, x0: 3, x1: 4, d0: 5, d1: 6, free: 7, effort: 8, line: 9, mark: 10 });
/**
 * Compile team t's zones into ctx.zn (rows) / ctx.znOn / ctx.znLine (mean depth of the back line per phase, −1 when no
 * defender is drawn). scale = PITCH_SCALE. Rare (kick-off, a tactic change).
 */
export function compileZones(ctx, t, z, slots, scale) {
  const o0 = t * SLOTS * PHASES * ZC, any = hasSpots(z);
  ctx.znOn[t] = any ? 1 : 0; ctx.znLine[t * 2] = -1; ctx.znLine[t * 2 + 1] = -1;
  for (let i = 0; i < SLOTS * PHASES * ZC; i++) ctx.zn[o0 + i] = 0;
  for (let kind = 0; kind < SETS; kind++) {                          // U67: set plays, raw
    ctx.spOn[t * SETS + kind] = hasSet(z, kind) ? 1 : 0;
    for (let k = 0; k < SLOTS; k++) for (let f = 0; f < SF; f++) ctx.sp[((t * SETS + kind) * SLOTS + k) * SF + f] = z ? z[setAt(kind, k) + f] | 0 : 0;
  }
  if (!any) return;
  for (let ph = 0; ph < PHASES; ph++) {
    let sum = 0, n = 0, drawn = 0;
    for (let k = 1; k < SLOTS; k++) if (slots[k].role === 'DF') { const v = getZone(z, k, ph); if (v) drawn++; sum += v ? v.d : formationSpot(ctx.T, slots[k], ph).d; n++; }
    const avg = n ? sum / n : 18;
    if (drawn) ctx.znLine[t * 2 + ph] = avg * scale;
    for (let k = 1; k < SLOTS; k++) {
      const v = getZone(z, k, ph); if (!v) continue;
      const o = o0 + (k * PHASES + ph) * ZC, r = ctx.zn, df = slots[k].role === 'DF';
      r[o] = 1; r[o + Z.x] = v.x * scale; r[o + Z.d] = v.d * scale; r[o + Z.x0] = v.x0 * scale; r[o + Z.x1] = v.x1 * scale; r[o + Z.d0] = v.d0 * scale; r[o + Z.d1] = v.d1 * scale;
      r[o + Z.free] = v.freedom; r[o + Z.effort] = v.effort;
      r[o + Z.line] = (ph === DEF ? v.d <= avg + (df ? 12 : 4) : v.d <= 44) ? 1 : 0;
      r[o + Z.mark] = (ph === DEF ? v.d <= 54 : v.d >= 60) ? 1 : 0;
    }
  }
}
