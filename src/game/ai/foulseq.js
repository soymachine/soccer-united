// ai/foulseq.js — player intents during the staged foul stoppage (U4,
// D-U4-game-0/1; owner: "when there is a foul, leave a couple of seconds with
// the rest of the players stopped ... then everyone goes back to their
// position and play resumes naturally").
//
//   'foul', 'sendoff'  everybody (CPU and human-controlled) stands: intent 0,
//                      turning to watch the foul spot (the offender watches the
//                      referee coming to him; during 'sendoff' all watch the
//                      player leaving). Scripted acts (the slide, the victim's
//                      fall and get-up) run on in actions.stepActs.
//   'reset'            everyone walks/jogs to his restart spot. Players with a
//                      FIXED target (resetTarget → 1) are steered here: the
//                      taker 0.6 m behind the ball, the wall (aux.fsMask) on the
//                      ball–goal line at wallDistance, opponents still inside
//                      wallDistance straight out of it, and for a penalty the
//                      box movers (aux.fsMask) to the box edge outside the arc and
//                      the defending keeper to his line. Everybody else follows
//                      the set-piece shape (setpiece.deadPhase, as for the kind
//                      being awarded) with the speed capped at a jog. Human input
//                      is ignored for the whole sequence (control.js).
//
// resetTarget is shared with rules.stepReset (the "everybody has arrived" check),
// so the walk and the check always agree. U10: it also gives the targets of the
// set-piece approach (ai/approach.js: throw-in / corner / goal kick / free kick
// after the ball went out or an offside — the taker runs in, nobody is placed). Deterministic: dmath via common.js, no
// PRNG, no allocation.

import { drawnSet } from './setdraw.js';
import { CX, WIDTH, LENGTH, GOAL, GOAL_AREA, PENALTY_BOX, defendedEnd, goalLineY, intoPitch, penaltySpot } from '../pitch.js';
import { defaultAim } from '../control.js';
import { atan2, cos, sin, sqrt, clamp, isScripted, isGK } from '../common.js';

const _w = new Float64Array(3);
const _s = new Float64Array(2);

/** Free-kick spot for a foul at (x, y): on the pitch, never inside the defenders' goal area (→ out[0..1]). */
export function foulSpotOf(fx, fy, defEnd, out) {
  const x = clamp(fx, 0.5, WIDTH - 0.5);
  let y = clamp(fy, 0.5, LENGTH - 0.5);
  const gy = goalLineY(defEnd), into = intoPitch(defEnd);
  if ((y - gy) * into < GOAL_AREA.depth && Math.abs(x - CX) < GOAL.halfWidth + 6) y = gy + into * GOAL_AREA.depth;
  out[0] = x; out[1] = y;
  return out;
}

/** Corner box spots [dx from the centre line, depth from the goal line] (U10: shared with rules.js setupCorner). */
export const CORNER_SPOTS = Object.freeze([Object.freeze([-3, 5]), Object.freeze([3, 7]), Object.freeze([-1, 11]), Object.freeze([5, 13])]);

/** Number of set bits of a 22-bit mask below bit i, and in all. */
function rankOf(mask, i) { let k = 0; for (let j = 0; j < i; j++) if ((mask >> j) & 1) k++; return k; }
function countOf(mask) { let k = 0; for (let j = 0; j < 22; j++) if ((mask >> j) & 1) k++; return k; }

/**
 * Restart spot of player i during 'reset' → out[0..1] (out[2] = face at the spot).
 * Returns 1 = fixed target (must arrive before the kick), 2 = hold (stand where he is),
 * 0 = free (set-piece shape, setpiece.deadPhase).
 */
export function resetTarget(ctx, state, i, out) {
  const r = state.restart;
  if (!r) return 0;
  const p = state.players[i], M = ctx.T.gameplay.match, aux = state.aux;
  if (i === r.takerId) {
    const aim = defaultAim(state, r.team);
    if (r.kind === 'throw') { out[0] = r.x; out[1] = r.y; out[2] = aim; return 1; }   // U10: on the line, at the ball
    out[0] = r.x - cos(aim) * 0.6; out[1] = r.y - sin(aim) * 0.6; out[2] = aim;
    return 1;
  }
  if (r.kind === 'corner' || (r.kind === 'freekick' && !((aux.fsMask >> i) & 1))) {   // U73: a man called into the wall leaves his drawn spot. U67: a drawn set play (its man markers move with their men: deadPhase)
    const j = drawnSet(ctx, state, i, out);
    // the kick waits for the men near that goal, not for those who stay back
    if (j === 1 && Math.abs(out[1] - r.y) < 45) { out[2] = atan2(r.y - out[1], r.x - out[0]); return 1; }
    if (j === 1 || j === 3) return 0;
  }
  const defTeam = 1 - r.team, defEnd = defendedEnd(defTeam, state.half), gy = goalLineY(defEnd), into = intoPitch(defEnd);
  if (r.kind === 'penalty') {
    if (i === defTeam * 11) { out[0] = CX; out[1] = gy + into * 0.3; out[2] = into > 0 ? Math.PI / 2 : -Math.PI / 2; return 1; }
    if (isGK(i) || !((aux.fsMask >> i) & 1)) return 2;
    // out of the box (its front edge + 1.5 m) and of the arc (wallDistance + 0.5 from the spot)
    penaltySpot(defEnd, _s);
    const ey = gy + into * (PENALTY_BOX.depth + 1.5), R = M.wallDistance_m + 0.5;
    let tx = clamp(p.x, CX - PENALTY_BOX.width / 2 - 1, CX + PENALTY_BOX.width / 2 + 1);
    const dy = ey - _s[1], dx = tx - _s[0];
    if (dx * dx + dy * dy < R * R) { const h = sqrt(R * R - dy * dy); tx = _s[0] + (dx < 0 ? -h : h); }
    out[0] = tx; out[1] = ey; out[2] = atan2(_s[1] - ey, _s[0] - tx);
    return 1;
  }
  // U10 (ai/approach.js): corner — the box set-up players (aux.fsMask) run to their spots
  if (r.kind === 'corner' && ((aux.fsMask >> i) & 1)) {
    const att = p.team === r.team, lo = p.team * 11;
    const k = rankOf(aux.fsMask, i) - rankOf(aux.fsMask, lo), sp = CORNER_SPOTS[k & 3];
    out[0] = CX + sp[0]; out[1] = gy + into * sp[1];
    if (!att) { out[0] += 0.8; out[1] -= into * 1.0; }          // the marker, goal-side
    out[2] = atan2(r.y - out[1], r.x - out[0]);
    return 1;
  }
  // free kick: the wall
  if (r.kind !== 'corner' && ((aux.fsMask >> i) & 1)) {
    const d = sqrt((CX - r.x) * (CX - r.x) + (gy - r.y) * (gy - r.y));
    const ux = d > 1e-6 ? (CX - r.x) / d : 0, uy = d > 1e-6 ? (gy - r.y) / d : into, R = M.wallDistance_m;
    const n = countOf(aux.fsMask), k = rankOf(aux.fsMask, i), off = (k - (n - 1) / 2) * 0.75;
    if (d < R + 0.6) {                                           // U78: nearer than the wall's distance: they stand on the goal line, between the posts
      out[0] = clamp(CX + (r.x - CX) * 0.35 + (k - (n - 1) / 2) * 0.85, CX - 3.2, CX + 3.2); out[1] = gy + into * 0.45; out[2] = atan2(r.y - out[1], r.x - out[0]);
      return 1;
    }
    out[0] = r.x + ux * R - uy * off; out[1] = r.y + uy * R + ux * off; out[2] = atan2(-uy, -ux);
    return 1;
  }
  // opponents inside wallDistance (U10: 2 m at a throw-in, Law 15): straight out of it
  if (p.team === defTeam) {
    const dx = p.x - r.x, dy = p.y - r.y, d = sqrt(dx * dx + dy * dy), R = r.kind === 'throw' ? M.throwDistance_m ?? 2 : M.wallDistance_m;
    if (d < R - 0.2) {
      const ux = d > 1e-6 ? dx / d : 0, uy = d > 1e-6 ? dy / d : -into;
      out[0] = clamp(r.x + ux * (R + 0.3), -1, WIDTH + 1); out[1] = clamp(r.y + uy * (R + 0.3), -1, LENGTH + 1); out[2] = atan2(-uy, -ux);
      return 1;
    }
  }
  return 0;
}

/** Turn p toward (x, y) by at most `step` rad. */
function turnTo(p, x, y, step) {
  const dx = x - p.x, dy = y - p.y;
  if (dx * dx + dy * dy < 0.01) return;
  const to = atan2(dy, dx);
  let d = to - p.face;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d <= -Math.PI) d += 2 * Math.PI;
  p.face = d > step ? p.face + step : d < -step ? p.face - step : to;
  if (p.face > Math.PI) p.face -= 2 * Math.PI; else if (p.face <= -Math.PI) p.face += 2 * Math.PI;
}

/** Intents of every player (human-controlled ones too) in 'foul' / 'sendoff' / 'reset'. */
export function foulSeqIntents(ctx, state) {
  const F = ctx.T.gameplay.foulSeq, ph = state.phase, aux = state.aux, r = state.restart, rf = state.referee;
  const n = state.players.length;
  if (ph === 'foul' || ph === 'sendoff') {
    const step = (F.watchTurn_degps * Math.PI / 180) * ctx.dt;
    const off = aux.fsBy >= 0 ? state.players[aux.fsBy] : null;
    const run = (F.runOn_s ?? 0) > 0 && r;           // U58: the others keep their deadPhase intents (positioning)
    for (let i = 0; i < n; i++) {
      const p = state.players[i];
      ctx.req[i] = 0;
      if (run && i !== aux.fsBy && i !== aux.fsOn && !p.sentOff) continue;
      ctx.ivx[i] = 0; ctx.ivy[i] = 0;
      if (p.sentOff || isScripted(p.act)) continue;
      if (p.vx * p.vx + p.vy * p.vy > 1) continue;            // still braking
      if (ph === 'sendoff' && off) turnTo(p, off.x, off.y, step);
      else if (i === aux.fsBy && rf && rf.target === i) turnTo(p, rf.x, rf.y, step);
      else if (r) turnTo(p, r.x, r.y, step);
    }
    return;
  }
  // 'reset'
  for (let i = 0; i < n; i++) {
    const p = state.players[i];
    if (p.sentOff) continue;
    ctx.req[i] = 0;
    if (isScripted(p.act)) { ctx.ivx[i] = 0; ctx.ivy[i] = 0; continue; }
    const f = resetTarget(ctx, state, i, _w);
    if (f === 2 || (f === 0 && p.ctrl >= 0)) { ctx.ivx[i] = 0; ctx.ivy[i] = 0; continue; }
    if (f === 1) {
      const dx = _w[0] - p.x, dy = _w[1] - p.y, d = sqrt(dx * dx + dy * dy);
      if (d < 0.05) {
        ctx.ivx[i] = 0; ctx.ivy[i] = 0;
        if (p.vx * p.vx + p.vy * p.vy < 1) turnTo(p, p.x + cos(_w[2]), p.y + sin(_w[2]), 0.25);
        continue;
      }
      let v = d > F.resetFar_m ? F.resetFarSpeed_mps : F.resetSpeed_mps;
      if (v > d * 3) v = d * 3;
      let ux = dx / d, uy = dy / d;
      if (d > 1) {
        // step round a body standing in the way (bodies do not pass through each other)
        for (let j = 0; j < n; j++) {
          const q = state.players[j];
          if (j === i || q.sentOff) continue;
          const qx = q.x - p.x, qy = q.y - p.y, ahead = qx * ux + qy * uy;
          if (ahead <= 0 || ahead > 2.2 || ahead > d) continue;
          const side = qx * -uy + qy * ux;                     // q's offset left (+) / right (−) of the path
          if (side > 1.1 || side < -1.1) continue;
          const k = side >= 0 ? -1 : 1;                        // pass on the other side
          const nx = ux - uy * k * 0.9, ny = uy + ux * k * 0.9, l = sqrt(nx * nx + ny * ny);
          ux = nx / l; uy = ny / l;
          break;
        }
      }
      ctx.ivx[i] = ux * v; ctx.ivy[i] = uy * v;
      continue;
    }
    // free: the set-piece shape intent (deadPhase), capped at a jog
    const vx = ctx.ivx[i], vy = ctx.ivy[i], v = sqrt(vx * vx + vy * vy), cap = F.resetFarSpeed_mps;
    if (v > cap) { ctx.ivx[i] = (vx / v) * cap; ctx.ivy[i] = (vy / v) * cap; }
  }
}
