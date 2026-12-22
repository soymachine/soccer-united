// ai/setdraw.js — U67 (D-U67-2): the set plays drawn on the tactical board (zones.js: CORNER / FREE KICK, FOR / AGAINST).
// The rows come compiled in ctx.sp / ctx.spOn (zones.compileZones). A team without a drawing keeps the old set-up.
//
//   setKind(ctx, state, team)       the drawing `team` uses for the current restart, or −1
//   drawnTaker(ctx, state, …)       the player drawn as the taker, or −1 (nobody drawn, sent off, too far away)
//   drawnSet(ctx, state, i, out)    0 nothing drawn · 1 out[0..1] = his spot · 2 he stands in the wall · 3 he marks a man
//   manMarkers(ctx, state)          who marks whom (ctx.spMk), once a tick
//
// Allocation-free, no PRNG draw.

import { CX, WIDTH, LENGTH } from '../pitch.js';
import { attackSign, attackGoalY, ownGoalY, dist, abs, clamp } from '../common.js';
import { slotOf } from '../state.js';
import { SETS, SLOTS, SF, SW, FK_FOR } from '../zones.js';

const FK_M = 45;          // free kicks within this of the goal line use the drawing (metres)
export const WALL_M = 40; // a wall only for kicks nearer than this (U73: 35 -> 40, as gameplay.match.wallSizes)
const TAKER_M = 60;       // a drawn taker farther away than this leaves it to the nearest man

export function setKind(ctx, state, team) { const r = state.restart; return r ? kindAt(ctx, state, team, r.kind, r.team, r.y) : -1; }
function kindAt(ctx, state, team, kind, by, y) {
  if (kind !== 'corner' && kind !== 'freekick') return -1;
  if (kind === 'freekick' && abs(attackGoalY(by, state.half) - y) > FK_M) return -1;
  const k = (kind === 'freekick' ? FK_FOR : 0) + (team === by ? 0 : 1);
  return ctx.spOn[team * SETS + k] ? k : -1;
}
const row = (team, kind, slot) => ((team * SETS + kind) * SLOTS + slot) * SF;

/** The player `team` has drawn as the taker of this kick (before state.restart exists), or −1. */
export function drawnTaker(ctx, state, kind, team, x, y) {
  const k = ctx.spOn ? kindAt(ctx, state, team, kind, team, y) : -1;
  if (k < 0) return -1;
  for (let i = team * 11 + 1; i < team * 11 + 11; i++) {
    const p = state.players[i];
    if (ctx.sp[row(team, k, slotOf(state, i)) + 2] === 1 && ctx.sp[row(team, k, slotOf(state, i))] > 0) return p.sentOff || dist(p.x, p.y, x, y) > TAKER_M ? -1 : i;
  }
  return -1;
}
/** Bits of `team`'s players drawn into the wall. */
export function drawnWall(ctx, state, team) {
  const k = setKind(ctx, state, team);
  let m = 0;
  if (k >= 0) for (let i = team * 11 + 1; i < team * 11 + 11; i++) { const o = row(team, k, slotOf(state, i)); if (!state.players[i].sentOff && ctx.sp[o] > 0 && ctx.sp[o + 2] === 2) m |= 1 << i; }
  return m;
}
export function drawnSet(ctx, state, i, out) {
  const r = state.restart, t = i < 11 ? 0 : 1, k = setKind(ctx, state, t);
  if (k < 0 || i % 11 === 0) return 0;
  let o = row(t, k, slotOf(state, i));
  if (!(ctx.sp[o] > 0)) return 0;
  // the drawn taker was too far away and another man takes it: they change places
  if (t === r.team && ctx.sp[o + 2] === 1 && i !== r.takerId) { o = row(t, k, slotOf(state, r.takerId)); if (!(ctx.sp[o] > 0)) return 0; }
  const job = ctx.sp[o + 2], sgn = attackSign(t, state.half), mine = t === r.team;
  let ax = ctx.sp[o] - 1 - SW / 2;                                      // own frame, right = +
  if ((sgn < 0 ? r.x : WIDTH - r.x) < CX) ax = -ax;                     // drawn for a ball on the right
  const d = ctx.sp[o + 1] - 1, gy = mine ? attackGoalY(t, state.half) : ownGoalY(t, state.half);
  out[0] = clamp(CX + (sgn < 0 ? ax : -ax), 1, WIDTH - 1);
  out[1] = clamp(mine ? gy - sgn * d : gy + sgn * d, 0.5, LENGTH - 0.5);
  if (job === 2 && dist(r.x, r.y, CX, gy) < WALL_M) return 2;           // farther out nobody needs a wall: he takes his spot
  return job === 1 && !mine ? 3 : 1;
}

/** The men within 24 m of the goal line, the nearest first, each get the nearest free marker. */
export function manMarkers(ctx, state) {
  const r = state.restart, mk = ctx.spMk; mk.fill(-1);
  if (!r) return;
  const t = 1 - r.team, k = setKind(ctx, state, t); if (k < 0) return;
  const gy = attackGoalY(r.team, state.half);
  let used = 0;
  for (let n = 0; n < 10; n++) {
    let a = -1, ad = 24;
    for (let j = r.team * 11 + 1; j < r.team * 11 + 11; j++) {
      const q = state.players[j], d = abs(gy - q.y);
      if (j !== r.takerId && !q.sentOff && !((used >> j) & 1) && d < ad) { ad = d; a = j; }
    }
    if (a < 0) return;
    used |= 1 << a;
    const q = state.players[a];
    let m = -1, md = 1e9;
    for (let i = t * 11 + 1; i < t * 11 + 11; i++) {
      const p = state.players[i], o = row(t, k, slotOf(state, i));
      if (p.sentOff || mk[i] >= 0 || !(ctx.sp[o] > 0) || ctx.sp[o + 2] !== 1) continue;
      const d = dist(p.x, p.y, q.x, q.y);
      if (d < md) { md = d; m = i; }
    }
    if (m < 0) return;
    mk[m] = a;
  }
}
