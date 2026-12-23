// ai/roles.js — per-tick role assignment (SYNTHESIS §3.4). Roles are
// recomputed every tick from the state (no stored role memory, so rollback
// and replays stay exact) into the AI workspace ctx.aiw:
//   CHASE    quickest AI player to the ball (intercept solver ctx.ttb); a pass
//            receiver (RECEIVE) always goes for his pass. On a team with a
//            human, the quickest AI team-mate chases only if he is quicker
//            than the human's player (D-S6-5).
//   PRESS    the next quickest (tactic `pressers`, + triggers, + counter-press),
//            within pressRange of the opposing carrier
//            (human team: the quickest AI mate within 1.5×pressRange).
//   SCREEN   U5: the quickest when the carrier is beyond the team's engage
//            depth (pressZone): he blocks the way to goal at that depth instead
//            (U5-fix-game: a slow human carrier after stallEngage_s of possession is engaged anyway)
//   COVER    U5: a defender behind a defender who stepped out to press
//   MARK     defending (or the ball loose and last played by the opponent):
//            outfield players whose formation spot is within markRange of
//            the ball take the free opponent nearest that spot (< markPick_m).
//   BLOCK    U29 (D-U29-1, roles.blockRange_m > 0: SIMULATION only): the carrier within blockRange_m of
//            our goal: the `blockers` nearest free AI outfield players step into his shooting line
//   SUPPORT / RETURN  everyone else (ai/shape.js targets).
// Ties resolve by player index, but each team only ever looks at its own
// players, so neither team gets an index-order advantage here.
// U5 (docs/design/tactics.md §3.4.2): every number comes from the team's view
// ctx.AIt[t].roles; the duty effects (ctx.dutyFx) shift the pressing pick
// (BWM / PF bonus, noPress, pressRangeMul) and the marking (noMark).

import { dist, isGK, isScripted, humanSlotOf, iqOf, attackSign, ownGoalY, sincosAt } from '../common.js';
import { WIDTH, LENGTH, CX, PITCH_SCALE } from '../pitch.js';
import { formationTarget, zoneRow, outsideZone } from './shape.js';
import { Z } from '../zones.js';
import { FX, dutyRow } from '../tactics.js';
import { slotOf } from '../state.js';
import { ASK } from '../duel.js';   // U92
import { formationOf } from '../teams.js';

export const ROLE = Object.freeze({ NONE: 0, CHASE: 1, PRESS: 2, MARK: 3, RECEIVE: 4, SCREEN: 5, COVER: 6, OFFER: 7, RUN: 8, DOUBLE: 9, BLOCK: 10 });
const _t = new Float64Array(2);
const _sc = new Float64Array(2);
const KMAX = 5;
const _ki = new Int16Array(KMAX);
const _kt = new Float64Array(KMAX);

/** Allocate the AI workspace on a sim context. */
export function initAI(ctx) {
  ctx.aiw = {
    role: new Int8Array(22),
    markOf: new Int16Array(22),     // MARK: the opponent; COVER: the team-mate covered
    line: new Float64Array(2),      // defensive line depth per team (m from own goal), shape.prepareShape
    ballD: new Float64Array(2),     // ball depth per team (m from own goal)
    dfAvg: new Float64Array(2),     // mean home depth of the team's defenders (formation)
    sq: new Float64Array(2).fill(1), sqAt: new Float64Array(2),   // U73: how much each block closes up on a big pitch, and around which depth (shape.squeezeOf)
    lineState: new Int8Array(2),    // U5: −1 drop, 0 hold, +1 step up (trap)
    offLine: new Float64Array(2),   // U5: offside line team t attacks (depth from t's own goal)
    offLineV: new Float64Array(2),  // U5b: speed at which that line steps toward team t (m/s, ≥ 0)
    shadowRcv: new Int16Array(2),   // U5: opponent whose pass line the presser shadows (−1 none)
    engage: new Float64Array(2),    // U5: engage depth this tick (m from own goal)
    early: new Int8Array(22),       // U5: 1 = this support run is mistimed (shape.supportTarget; sprinted)
    call: new Int8Array(22),        // U15: 1 = this player calls for the ball (winger run; HUD hand, carrier bonus)
    runRef: new Int16Array(22),     // U55: RUN markOf 4 (third man): the forward whose lane he runs into (set the same tick)
    tmp: new Float64Array(8),
  };
}

/** U5 pressing triggers (stateless, this tick's data; bit mask of roles.triggers). */
function triggers(ctx, state, t, mask, poss) {
  const b = state.ball, F = ctx.AIt[t].formations, sgn = attackSign(t, state.half);
  let hit = 0;
  if ((mask & 1) && b.owner < 0 && state.aux.passTo >= 0 && state.players[state.aux.passTo].team === 1 - t && b.vy * sgn > F.backPassVy_mps) hit |= 1;
  if ((mask & 16) && b.owner < 0 && state.aux.passTo === (1 - t) * 11) hit |= 16;
  if (poss === 1 - t) {
    const o = state.players[b.owner];
    if ((mask & 2) && (o.x < 6 || o.x > WIDTH - 6)) hit |= 2;
    if (mask & 4) { _sc[0] = o.face; sincosAt(_sc, 0); if (-_sc[0] * sgn < -0.2) hit |= 4; }
    if (mask & 8) { const dx = b.x - o.x, dy = b.y - o.y; if (dx * dx + dy * dy > 1.44) hit |= 8; }
  }
  return hit;
}

/**
 * U66 (D-U66-7): may player j leave his drawn zone for something at (x, y)? No drawn spot = yes. slack m (HOLD 0, ROAM
 * twice as much + 6). The emergencies do not ask: the pass receiver, BLOCK, COVER and a carrier within 26 m of our goal.
 */
function reach(ctx, state, j, x, y, slack) {
  const o = zoneRow(ctx, state, j);
  return o < 0 || !outsideZone(ctx, state, j, o, x, y, slack);
}
/** U66: 1 = he may mark: midfielders and defenders as always; with a drawn spot, whoever is drawn back. */
function marks(ctx, state, j, q) {
  const o = zoneRow(ctx, state, j);
  return o < 0 ? q.role !== 'FW' : ctx.zn[o + Z.mark] > 0;
}

export function assignRoles(ctx, state, poss) {
  const b = state.ball, w = ctx.aiw, role = w.role, markOf = w.markOf, aux = state.aux, fx = ctx.dutyFx;
  role.fill(0); markOf.fill(-1); w.call.fill(0);
  const rcv = aux.passTo;
  for (let t = 0; t < 2; t++) {
    const A = ctx.AIt[t].roles;
    w.shadowRcv[t] = -1;
    const hs = humanSlotOf(state, t);
    const hp = hs >= 0 ? state.players[state.ctrlOf[hs]] : null;
    const humanChasing = hp && !hp.sentOff && hp.act !== 'down' && hp.act !== 'getup' && hp.act !== 'roll' && hp.act !== 'slide' && !isGK(hp.id);
    const rcvMine = rcv >= 0 && state.players[rcv].team === t;
    if (rcvMine && state.players[rcv].ctrl < 0 && b.owner < 0) role[rcv] = ROLE.RECEIVE;
    if (hs >= 0) askRoles(ctx, state, t, poss, role, markOf, w, hp);   // U92: what a human has asked of this side
    if (poss === t) { attackRoles(ctx, state, t, role, markOf, w); continue; }
    const sgn = attackSign(t, state.half), og = ownGoalY(t, state.half);
    const o = poss === 1 - t ? state.players[b.owner] : null;
    const cd = o ? (o.y - og) * sgn : 0;                    // carrier depth from our goal
    // engage depth and extra pressers (pressZone, triggers, counter-press)
    let engage = A.engageDepth, extra = A.pressers;
    if (A.triggers !== 0 && triggers(ctx, state, t, A.triggers, poss) !== 0) { engage += A.triggerBoost; extra += 1; }
    const lossT = t === 0 ? aux.lossT0 : aux.lossT1;
    if (A.counterPress_s > 0 && state.tick - lossT < A.counterPress_s / ctx.dt) { engage = 1; extra += A.counterPressers; }
    // U5-fix-game stall breaker (D-U5-fix-game-3): a slow HUMAN carrier after stallEngage_s of their possession is engaged
    if (o && o.ctrl >= 0 && engage < 1 && state.tick - lossT >= A.stallEngage_s / ctx.dt && o.vx * o.vx + o.vy * o.vy < A.stallSpeed_mps * A.stallSpeed_mps) engage = 1;
    if (extra > KMAX - 1) extra = KMAX - 1;
    w.engage[t] = engage * LENGTH;
    // k quickest AI outfield players (ttb − duty press bonus + tired penalty)
    let nk = 0;
    const near = o !== null && cd < 26;                     // U66: a carrier this close to our goal is everybody's
    for (let j = t * 11 + 1; j < t * 11 + 11; j++) {
      const q = state.players[j];
      if (q.ctrl >= 0 || q.sentOff || q.act === 'down' || q.act === 'getup' || q.act === 'roll') continue;
      const row = dutyRow(state, j);
      let tt = ctx.ttb[j] - fx[row + FX.pressBonus_s] + fx[row + FX.chaseDelay_s];   // U6-fix: NO PRESS waits
      if (o && cd > LENGTH / 2) tt -= fx[row + FX.pressFwd_s];
      if (q.stamina < A.tiredStamina) tt += A.tiredPress_s;
      if (ctx.znOn[t] && !near && !reach(ctx, state, j, b.x, b.y, 6)) tt += b.owner < 0 ? 0.6 : 1.5;   // U66: the ball is another man's
      // insertion into the sorted top-KMAX (ties: lower index first, as before)
      let k = nk < KMAX ? nk : KMAX;
      if (k === KMAX && tt >= _kt[KMAX - 1]) continue;
      if (k === KMAX) k = KMAX - 1;
      while (k > 0 && _kt[k - 1] > tt) { _kt[k] = _kt[k - 1]; _ki[k] = _ki[k - 1]; k--; }
      _kt[k] = tt; _ki[k] = j;
      if (nk < KMAX) nk++;
    }
    const c1 = nk > 0 ? _ki[0] : -1, t1 = nk > 0 ? _kt[0] : 1e9;
    const hT = humanChasing ? ctx.ttb[hp.id] : 1e9;
    const engaged = !o || cd <= engage * LENGTH;
    if (c1 >= 0 && (!humanChasing || t1 < hT) && !rcvMine) role[c1] = engaged || hp ? ROLE.CHASE : ROLE.SCREEN;
    if (o && !hp && engaged) {
      // the next `extra` quickest (as U4 with extra = 1: the second quickest, if within range)
      for (let k = 1; k < nk && k <= extra; k++) {
        const j = _ki[k], q = state.players[j], row = dutyRow(state, j);
        if (fx[row + FX.noPress] > 0 || (ctx.znOn[t] && !near && !reach(ctx, state, j, o.x, o.y, 6))) continue;
        if (dist(q.x, q.y, o.x, o.y) < A.pressRange_m * fx[row + FX.pressRangeMul]) role[j] = ROLE.PRESS;
      }
    }
    // U6 (D-U6-game-3): a PRESS instruction (pressMe) closes the carrier down within his press range
    // even when the team already has its pressers (and when a human plays for the team)
    if (o && engaged) {
      for (let k = 0; k < nk; k++) {
        const j = _ki[k], q = state.players[j], row = dutyRow(state, j);
        if (role[j] !== 0 || fx[row + FX.pressMe] <= 0) continue;
        if (dist(q.x, q.y, o.x, o.y) < A.pressRange_m * fx[row + FX.pressRangeMul]) role[j] = ROLE.PRESS;
      }
    }
    if (hp && o && c1 >= 0 && role[c1] === 0) {
      if (dist(state.players[c1].x, state.players[c1].y, o.x, o.y) < A.pressRange_m * 1.5) role[c1] = ROLE.PRESS;
    }
    // U15: 2 v 1 on a good carrier (doubleTeam)
    if (o && engaged && A.doubleChance > 0) doubleTeam(ctx, state, t, o, hp, c1, role, markOf);
    if (A.second !== undefined && A.second !== null && !o) secondBalls(ctx, state, t, nk, role, A.second);   // U92
    // cover shadow target: the opponent (≠ carrier) within 25 m of the carrier nearest our goal line
    if (o && A.pressShadow > 0) {
      let best = -1, bd = 1e9;
      for (let k = (1 - t) * 11 + 1; k < (1 - t) * 11 + 11; k++) {
        const q = state.players[k];
        if (q.sentOff || k === b.owner) continue;
        if (dist(q.x, q.y, o.x, o.y) > 25) continue;
        const d = (q.y - og) * sgn;
        if (d < bd) { bd = d; best = k; }
      }
      w.shadowRcv[t] = best;
    }
    // cover: a defender who stepped out (CHASE / PRESS) gets a team-mate behind him
    if (o && A.coverDrop_m > 0) cover(state, t, role, markOf);
    // U29 (D-U29-1): close the shooting line (SIMULATION; blockRange_m absent = off)
    if (o && A.blockRange_m > 0) block(state, t, o, role, markOf, A);
    // markers
    if (poss === 1 - t || (poss < 0 && b.lastTeam === 1 - t)) {
      let used = 0, spare = -1;
      if (A.spareMan > 0) spare = spareOf(ctx, state, t);
      if (A.follow !== undefined && A.follow.out_m > 0) used = followMen(ctx, state, t, role, markOf, A.follow);
      for (let j = t * 11 + 1; j < t * 11 + 11; j++) {
        const q = state.players[j];
        if (role[j] !== 0 || q.ctrl >= 0 || q.sentOff || !marks(ctx, state, j, q) || j === spare) continue;
        if (fx[dutyRow(state, j) + FX.noMark] > 0) continue;
        formationTarget(ctx, state, j, poss, _t);
        const tight = fx[dutyRow(state, j) + FX.markTight];   // U6: TIGHT marks further from the ball
        if (dist(_t[0], _t[1], b.x, b.y) > A.markRange_m * (1 + 0.5 * tight)) continue;
        let best = -1, bd = A.markPick_m * (0.8 + 0.04 * q.attr.positioning);
        for (let k = (1 - t) * 11 + 1; k < (1 - t) * 11 + 11; k++) {
          const o2 = state.players[k];
          if (o2.sentOff || k === b.owner || (used & (1 << (k - (1 - t) * 11)))) continue;
          const d = dist(o2.x, o2.y, _t[0], _t[1]);
          if (d < bd && (ctx.znOn[t] === 0 || reach(ctx, state, j, o2.x, o2.y, 5))) { bd = d; best = k; }
        }
        if (best >= 0) { role[j] = ROLE.MARK; markOf[j] = best; used |= 1 << (best - (1 - t) * 11); }
      }
      // U29 (D-U29-1, SIMULATION: aerialContest_m > 0): an opponent's ball in the air toward our box: a marker
      // who reaches it within aerialSlack_s of his man attacks it (CHASE: header / dive header) instead of
      // standing goal-side of him
      if (A.aerialContest_m > 0 && b.owner < 0 && b.z > 0.8 && b.lastTeam === 1 - t) {
        const og = ownGoalY(t, state.half), ax = b.x - CX, ay = b.y - og;
        if (ax * ax + ay * ay < A.aerialContest_m * A.aerialContest_m) {
          for (let j = t * 11 + 1; j < t * 11 + 11; j++) {
            if (role[j] === ROLE.MARK && ctx.ttb[j] <= ctx.ttb[markOf[j]] + A.aerialSlack_s) role[j] = ROLE.CHASE;
          }
        }
      }
    }
  }
}

/** COVER (§3.4.2): the nearest free AI defender to a defender who is CHASE / PRESS. */
function cover(state, t, role, markOf) {
  for (let j = t * 11 + 1; j < t * 11 + 11; j++) {
    const q = state.players[j];
    if ((role[j] !== ROLE.CHASE && role[j] !== ROLE.PRESS) || q.role !== 'DF') continue;
    let best = -1, bd = 1e9;
    for (let k = t * 11 + 1; k < t * 11 + 11; k++) {
      const c = state.players[k];
      if (k === j || role[k] !== 0 || c.role !== 'DF' || c.ctrl >= 0 || c.sentOff) continue;
      const d = dist(c.x, c.y, q.x, q.y);
      if (d < bd) { bd = d; best = k; }
    }
    if (best >= 0) { role[best] = ROLE.COVER; markOf[best] = j; }
    return;
  }
}

/**
 * U29 BLOCK (D-U29-1): the opposing carrier o within blockRange_m of our goal centre: the `blockers`
 * nearest AI outfield players that are free, marking or covering go to his shooting line, blockDist_m
 * (+ blockStep_m for the second) from him toward the goal centre (target in ai/team.js; markOf = k).
 */
function block(state, t, o, role, markOf, A) {
  const og = ownGoalY(t, state.half), gx = CX - o.x, gy = og - o.y, gd = Math.sqrt(gx * gx + gy * gy);
  if (gd > A.blockRange_m || gd < 1) return;
  const n = A.blockers > 0 ? A.blockers : 1;
  for (let k = 0; k < n && k < 2; k++) {
    const r = A.blockDist_m + k * A.blockStep_m;
    if (r > gd - 1) break;
    const px = o.x + (gx / gd) * r, py = o.y + (gy / gd) * r;
    let best = -1, bd = 1e9;
    for (let j = t * 11 + 1; j < t * 11 + 11; j++) {
      const q = state.players[j], rj = role[j];
      if (q.ctrl >= 0 || q.sentOff || isScripted(q.act) || q.act === 'down' || q.act === 'getup') continue;
      if (rj !== 0 && rj !== ROLE.MARK && rj !== ROLE.COVER) continue;
      const dx = q.x - px, dy = q.y - py, d2 = dx * dx + dy * dy;
      if (d2 < bd) { bd = d2; best = j; }
    }
    if (best < 0) break;
    role[best] = ROLE.BLOCK; markOf[best] = k;
  }
}

/** MAN marking's free defender: the DF with the smallest home depth (ties: lower slot). */
function spareOf(ctx, state, t) {
  const slots = formationOf(ctx.T, state.form[t]).slots;
  let best = -1, bd = 1e9;
  for (let j = t * 11 + 1; j < t * 11 + 11; j++) {
    const q = state.players[j];
    if (q.sentOff || q.role !== 'DF') continue;
    const d = slots[slotOf(state, j)].d;
    if (d < bd) { bd = d; best = j; }
  }
  return best;
}

/** U92 (D-U92-4): the player a human of side t has given an order to (ctl.ask) carries it out, before anything else is dealt out. */
function askRoles(ctx, state, t, poss, role, markOf, w, hp) {
  for (let s = 0; s < 2; s++) {
    const c = state.ctl[s], j = c.askId;
    if (c.ask === ASK.NONE || j < 0 || state.players[j].team !== t || role[j] !== 0) continue;
    const q = state.players[j];
    if (q.ctrl >= 0 || q.sentOff || isScripted(q.act)) continue;
    if (c.ask === ASK.PRESS) {
      if (poss !== 1 - t) continue;
      const o = state.players[state.ball.owner];
      // with his human on the carrier he comes from the other side (2 v 1); else he goes straight at him
      const on = hp && (hp.x - o.x) * (hp.x - o.x) + (hp.y - o.y) * (hp.y - o.y) < 49;
      role[j] = on ? ROLE.DOUBLE : ROLE.CHASE; markOf[j] = on ? hp.id : -1;
    } else if (poss === t) {
      if (c.ask === ASK.RUN) { role[j] = ROLE.RUN; markOf[j] = 5; } else { role[j] = ROLE.OFFER; markOf[j] = 0; }
    } else continue;
    w.call[j] = 1;
  }
}

/**
 * U92 (D-U92-5): the second ball: a loose ball on the ground (nobody's pass) within box_m of either goal is everybody's
 * who gets there in time: the next `n` quickest of each side within slack_s of its quickest go for it too.
 */
function secondBalls(ctx, state, t, nk, role, S) {
  const b = state.ball;
  if (b.owner >= 0 || state.aux.passTo >= 0 || state.aux.shot !== 0 || b.z > 1) return;
  const dy = b.y < LENGTH - b.y ? b.y : LENGTH - b.y, dx = b.x - CX;
  if (dy > S.box_m || dx > S.box_m || dx < -S.box_m) return;
  for (let k = 1, n = 0; k < nk && n < S.n; k++) if (_kt[k] < S.max_s && _kt[k] < _kt[0] + S.slack_s) { role[_ki[k]] = ROLE.CHASE; n++; }
}

/**
 * U15 (owner: "in ocasiones hacer trap 2 defensas vs 1 rival, si el rival tiene cierto nivel"): when
 * the opposing carrier is good on the ball ((dribbling + speed) / 2 ≥ doubleMinAttr) and one of ours
 * is already on him (the chaser or the human's player within doubleFirst_m), the nearest other AI
 * outfield player within doubleRange_m closes him from the other side (ROLE.DOUBLE, markOf = the first
 * defender). It happens in some doubleWindow_s windows only: stateless hash < doubleChance, a bit more
 * often the better the carrier, so it is a sometimes thing and replays/rollback stay exact.
 */
function doubleTeam(ctx, state, t, o, hp, c1, role, markOf) {
  const A = ctx.AIt[t].roles, b = state.ball;
  const qa = (o.attr.dribbling + o.attr.speed) * 0.5;
  if (qa < A.doubleMinAttr) return;
  const W = Math.max(1, Math.round(A.doubleWindow_s / ctx.dt));
  if (hash3((state.tick / W) | 0, b.owner, state.aux.firstKick) >= A.doubleChance * (1 + (qa - A.doubleMinAttr) * 0.12)) return;
  let f = -1;
  const fr2 = A.doubleFirst_m * A.doubleFirst_m;
  if (hp && !hp.sentOff && !isGK(hp.id) && (hp.x - o.x) * (hp.x - o.x) + (hp.y - o.y) * (hp.y - o.y) < fr2) f = hp.id;
  else if (c1 >= 0 && (role[c1] === ROLE.CHASE || role[c1] === ROLE.PRESS)) {
    const c = state.players[c1];
    if ((c.x - o.x) * (c.x - o.x) + (c.y - o.y) * (c.y - o.y) < fr2) f = c1;
  }
  if (f < 0) return;
  let best = -1, bd = A.doubleRange_m * A.doubleRange_m;
  for (let j = t * 11 + 1; j < t * 11 + 11; j++) {
    const q = state.players[j];
    if (j === f || q.ctrl >= 0 || q.sentOff || isScripted(q.act)) continue;
    const r = role[j];
    if (r !== 0 && r !== ROLE.MARK && r !== ROLE.PRESS && r !== ROLE.COVER) continue;
    if (ctx.znOn[t] && !reach(ctx, state, j, o.x, o.y, 6)) continue;   // U66
    const d2 = (q.x - o.x) * (q.x - o.x) + (q.y - o.y) * (q.y - o.y);
    if (d2 < bd) { bd = d2; best = j; }
  }
  if (best >= 0) { role[best] = ROLE.DOUBLE; markOf[best] = f; }
}

/** Stateless hash of (a, b, salt) → [0, 1). */
function hash3(a, b, salt) {
  let h = Math.imul(a ^ Math.imul(b + 1, 0x9e3779b1) ^ Math.imul(salt + 13, 0x7feb352d), 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * U15 attacking roles of team t (in possession; the carrier may be a human):
 *   RUN    a winger (MF / FW whose slot is ≥ wingSlotX from the centre) in his run window (every
 *          wingRunEvery_s, phase by player, at most 2 at once) when the ball is beyond wingRunFrom·L
 *          and the carrier within wingRunRange_m: he calls for the ball (aiw.call) for wingCall_s,
 *          then makes the run (markOf 0 = calling, 1 = running; target in ai/team.js runTarget)
 *   OFFER  the offerN nearest other AI team-mates within offerRange_m come short to offer a line
 *          (target in ai/team.js offerTarget) while the ball is short of offerMaxDepth·L; rest-defenders stay
 *          home once the ball is past 0.45·L, forwards once it is past halfway
 */
function attackRoles(ctx, state, t, role, markOf, w) {
  const A = ctx.AIt[t].roles, b = state.ball, fx = ctx.dutyFx;
  if (b.owner < 0) return;
  const o = state.players[b.owner];
  const sgn = attackSign(t, state.half), og = ownGoalY(t, state.half);
  const ballD = (b.y - og) * sgn;
  if (A.combo) wallRun(ctx, state, t, role, markOf, w, A.combo, ballD, o);   // U89
  if (A.wingRunEvery_s > 0 && ballD > A.wingRunFrom * LENGTH) {
    const slots = formationOf(ctx.T, state.form?.[t]).slots;
    const P = Math.max(1, Math.round(A.wingRunEvery_s / ctx.dt)), Lc = Math.round(A.wingCall_s / ctx.dt), Rn = Math.round(A.wingRun_s / ctx.dt);
    const rr2 = A.wingRunRange_m * A.wingRunRange_m;
    let n = 0;
    for (let j = t * 11 + 1; j < t * 11 + 11 && n < 2; j++) {
      const q = state.players[j];
      if (j === b.owner || q.ctrl >= 0 || q.sentOff || role[j] !== 0 || isScripted(q.act)) continue;
      const zo = zoneRow(ctx, state, j);                            // U66: drawn high and wide = a winger, whatever his position
      if (zo < 0 ? q.role === 'DF' : (ctx.zn[zo + Z.mark] === 0 || ctx.zn[zo + Z.free] === 1)) continue;
      const sx = zo < 0 ? slots[slotOf(state, j)].x - 34 : ctx.zn[zo + Z.x] / PITCH_SCALE - 34;
      if (sx < A.wingSlotX && sx > -A.wingSlotX) continue;
      const ph = (state.tick + j * 131) % P;
      if (ph >= Lc + Rn) continue;
      if ((q.y - og) * sgn < ballD - 20) continue;                  // not far behind the play
      if ((q.x - o.x) * (q.x - o.x) + (q.y - o.y) * (q.y - o.y) > rr2) continue;
      role[j] = ROLE.RUN; markOf[j] = ph < Lc ? 0 : 1; w.call[j] = 1; n++;
    }
  }
  if (A.gapRun !== undefined && A.gapRun.stepOut_m > 0) gapRuns(ctx, state, t, role, markOf, w, A.gapRun, o);
  if (A.dummy !== undefined && A.dummy.every_s > 0) dummyRuns(ctx, state, t, role, markOf, w, A.dummy, ballD, o);
  let pressed = A.offerPress_m <= 0;
  if (!pressed) {                                           // offerPress_m > 0: only a carrier with an opponent that close
    const pr2 = A.offerPress_m * A.offerPress_m;
    for (let k = (1 - t) * 11; k < (1 - t) * 11 + 11 && !pressed; k++) {
      const q = state.players[k];
      if (!q.sentOff && (q.x - o.x) * (q.x - o.x) + (q.y - o.y) * (q.y - o.y) < pr2) pressed = true;
    }
  }
  if (A.offerN > 0 && pressed && ballD < A.offerMaxDepth * LENGTH) {   // build-up and midfield only: in the last third they attack the box
    const or2 = A.offerRange_m * A.offerRange_m, restHome = ballD > 0.45 * LENGTH, fwUp = ballD > 0.5 * LENGTH;
    for (let k = 0; k < A.offerN; k++) {
      let best = -1, bd = or2;
      for (let j = t * 11 + 1; j < t * 11 + 11; j++) {
        const q = state.players[j];
        if (j === b.owner || q.ctrl >= 0 || q.sentOff || role[j] !== 0 || isScripted(q.act)) continue;
        const zo = zoneRow(ctx, state, j);                          // U66
        if (zo >= 0 && (ctx.zn[zo + Z.free] === 1 || outsideZone(ctx, state, j, zo, o.x, o.y, 8))) continue;
        if ((restHome && (zo < 0 ? fx[dutyRow(state, j) + FX.isRest] > 0 : ctx.zn[zo + Z.line] > 0)) || (fwUp && q.role === 'FW')) continue;
        const d2 = (q.x - o.x) * (q.x - o.x) + (q.y - o.y) * (q.y - o.y);
        if (d2 < bd) { bd = d2; best = j; }
      }
      if (best < 0) break;
      role[best] = ROLE.OFFER; markOf[best] = k;
    }
  }
}

/**
 * U89 (D-U89-1) — roles.combo, LA PARED: the man who has just passed short to the carrier goes on into the space ahead
 * (RUN markOf 5; target ai/team.js dummyTarget) for run_s instead of trotting back to his spot, and calls for the ball.
 * From from·L on; a defender only past dfFrom·L with others behind him. The better his IQ, the more often he sees it
 * (stateless: the kick's tick decides). It works for a human's side too: his old man runs on when he passes.
 */
function wallRun(ctx, state, t, role, markOf, w, CB, ballD, o) {
  const aux = state.aux, j = aux.kickId;
  if (j < 0 || j === state.ball.owner || aux.kickT > CB.run_s || ballD < CB.from * LENGTH) return;
  const q = state.players[j];
  if (q.team !== t || isGK(j) || q.ctrl >= 0 || q.sentOff || isScripted(q.act) || role[j] !== 0) return;
  if (q.role === 'DF' && ballD < CB.dfFrom * LENGTH) return;
  if ((q.x - o.x) * (q.x - o.x) + (q.y - o.y) * (q.y - o.y) > CB.near_m * CB.near_m) return;
  if (hash3(state.tick - Math.round(aux.kickT / ctx.dt), j, aux.firstKick) >= CB.p * iqOf(q) * 0.14) return;
  const sgn = attackSign(t, state.half), og = ownGoalY(t, state.half);
  if (state.aux.offRule && (q.y - og) * sgn > w.offLine[t]) return;
  role[j] = ROLE.RUN; markOf[j] = 5; w.call[j] = 1;
}

/**
 * U55 (D-U55-2/3, owner: beat a low block with movement) — roles.dummy, team t in possession with the ball beyond
 * from·L and the carrier within range_m:
 *   AMAGO   a forward on the last line (within near_m of the offside line, onside) in his window (every_s, phase by
 *           player, at most one at once): check_s coming short (markOf 2: check_m toward the ball, away from goal),
 *           then go_s turning and sprinting in behind (markOf 3: go_m beyond the line, calling for the ball)
 *   TERCER HOMBRE  (third 1) while that forward comes short, the nearest midfielder within thirdNear_m of him runs
 *           in behind into the lane he left (markOf 3), calling for the ball
 * Stateless (the phase comes from the tick), like the U15 winger runs. Targets: ai/team.js runTarget.
 */
function dummyRuns(ctx, state, t, role, markOf, w, DM, ballD, o) {
  if (ballD < DM.from * LENGTH) return;
  const sgn = attackSign(t, state.half), og = ownGoalY(t, state.half), offL = w.offLine[t];
  const P = Math.max(1, Math.round(DM.every_s / ctx.dt)), C = Math.round(DM.check_s / ctx.dt), G = Math.round(DM.go_s / ctx.dt);
  const rr2 = DM.range_m * DM.range_m;
  for (let j = t * 11 + 1; j < t * 11 + 11; j++) {
    const q = state.players[j];
    if (j === state.ball.owner || q.ctrl >= 0 || q.sentOff || role[j] !== 0 || q.role !== 'FW' || isScripted(q.act)) continue;
    const ph = (state.tick + j * 173) % P;
    if (ph >= C + G) continue;
    const dq = (q.y - og) * sgn;
    if (dq < offL - DM.near_m || (ph < C && dq > offL)) continue;   // on the last line; starts onside
    if ((q.x - o.x) * (q.x - o.x) + (q.y - o.y) * (q.y - o.y) > rr2) continue;
    role[j] = ROLE.RUN; markOf[j] = ph < C ? 2 : 3; if (ph >= C) w.call[j] = 1;
    if (DM.third > 0 && ph < C) {                              // the third man goes while the forward comes short
      let best = -1, bd = DM.thirdNear_m * DM.thirdNear_m;
      for (let k = t * 11 + 1; k < t * 11 + 11; k++) {
        const m = state.players[k];
        if (k === state.ball.owner || m.ctrl >= 0 || m.sentOff || role[k] !== 0 || m.role !== 'MF' || isScripted(m.act)) continue;
        if ((m.y - og) * sgn > offL) continue;                  // onside
        const d2 = (m.x - q.x) * (m.x - q.x) + (m.y - q.y) * (m.y - q.y);
        if (d2 < bd) { bd = d2; best = k; }
      }
      if (best >= 0) { role[best] = ROLE.RUN; markOf[best] = 4; w.call[best] = 1; w.runRef[best] = j; }
    }
    return;                                                     // one at a time
  }
}

/**
 * U55 (D-U55-4, owner: the low block should react to movement) — roles.follow: SALIR CON EL DELANTERO. Defending,
 * an opposing attacker (FW / MF, not the carrier) in front of our line (line − 2 .. line + out_m) within reach_m of the
 * ball is picked up by the defender of that zone: the free DF of our line laterally nearest him
 * (within zone_m; a DF in or near the line, by where he stands) marks him (ROLE.MARK, goal-side, team.js) and so steps out with him when he comes short; the rest of
 * the line holds, leaving the gap behind the follower (what a third man or a short through ball attacks).
 * At most n followers, nearest attackers to the ball first. Returns the opponents taken (bit mask, as the markers' `used`).
 */
function followMen(ctx, state, t, role, markOf, FL) {
  const b = state.ball, w = ctx.aiw, sgn = attackSign(t, state.half), og = ownGoalY(t, state.half), line = w.line[t];
  let used = 0, tried = 0;
  for (let n = 0; n < FL.n; n++) {
    let bk = -1, bd = FL.reach_m * FL.reach_m;
    for (let k = (1 - t) * 11 + 1; k < (1 - t) * 11 + 11; k++) {
      const o = state.players[k];
      if (o.sentOff || k === b.owner || o.role === 'DF' || (tried & (1 << (k - (1 - t) * 11)))) continue;
      const dk = (o.y - og) * sgn;
      if (dk < line - 2 || dk > line + FL.out_m) continue;
      const d2 = (o.x - b.x) * (o.x - b.x) + (o.y - b.y) * (o.y - b.y);
      if (d2 < bd) { bd = d2; bk = k; }
    }
    if (bk < 0) return used;
    const o = state.players[bk];
    let bj = -1, bx = FL.zone_m;
    for (let j = t * 11 + 1; j < t * 11 + 11; j++) {
      const q = state.players[j];
      if (role[j] !== 0 || q.ctrl >= 0 || q.sentOff || q.role !== 'DF') continue;
      if (((q.y - og) * sgn) > line + 4) continue;              // in (or near) the line: his zone is where he stands
      const dx = q.x > o.x ? q.x - o.x : o.x - q.x;
      if (dx < bx && (ctx.znOn[t] === 0 || reach(ctx, state, j, o.x, o.y, 6))) { bx = dx; bj = j; }
    }
    tried |= 1 << (bk - (1 - t) * 11);                         // no DF in that zone: the usual markers may take him
    if (bj >= 0) { role[bj] = ROLE.MARK; markOf[bj] = bk; used |= 1 << (bk - (1 - t) * 11); }
  }
  return used;
}

/**
 * U55 (D-U55-6, owner: movement that opens a low block) — roles.gapRun, ATACAR LA ESPALDA DEL CENTRAL: team t in
 * possession; an opposing DF who has stepped out of his line (stepOut_m or more in front of the opponents' offside
 * line) with one of our players within drag_m of him has been dragged out: the nearest other FW / MF of ours
 * (not the carrier, onside, within runNear_m of that spot) runs in behind into his lane (RUN markOf 4, runRef = that
 * DF; ai/team.js dummyTarget), calling for the ball (the carrier's through ball). Stateless; one at a time.
 */
function gapRuns(ctx, state, t, role, markOf, w, GR, o) {
  const sgn = attackSign(t, state.half), og = ownGoalY(t, state.half), offL = w.offLine[t];
  for (let k = (1 - t) * 11 + 1; k < (1 - t) * 11 + 11; k++) {
    const d = state.players[k];
    if (d.sentOff || d.role !== 'DF') continue;
    const dd = (d.y - og) * sgn;                                // his depth, from our goal
    if (dd > offL - GR.stepOut_m) continue;                      // still in his line
    let dragged = false;
    for (let j = t * 11 + 1; j < t * 11 + 11 && !dragged; j++) {
      const q = state.players[j];
      if (!q.sentOff && (q.x - d.x) * (q.x - d.x) + (q.y - d.y) * (q.y - d.y) < GR.drag_m * GR.drag_m) dragged = true;
    }
    if (!dragged) continue;
    let best = -1, bd = GR.runNear_m * GR.runNear_m;
    for (let j = t * 11 + 1; j < t * 11 + 11; j++) {
      const q = state.players[j];
      if (j === state.ball.owner || q.ctrl >= 0 || q.sentOff || role[j] !== 0 || q.role === 'DF' || isScripted(q.act)) continue;
      if ((q.y - og) * sgn > offL) continue;                     // onside
      const qx = q.x - d.x, qy = q.y - d.y, d2 = qx * qx + qy * qy;
      if (d2 < GR.drag_m * GR.drag_m) continue;                  // not the dragged man himself
      if (d2 < bd) { bd = d2; best = j; }
    }
    if (best >= 0) { role[best] = ROLE.RUN; markOf[best] = 4; w.call[best] = 1; w.runRef[best] = k; return; }
  }
}

