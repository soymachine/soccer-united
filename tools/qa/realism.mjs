#!/usr/bin/env node
// realism.mjs — U25 (R0 of docs/research/SIM-REALISM-PLAN.md): how close an AI-vs-AI match is to real
// football. Runs N matches through fun.mjs's runFunMatch (same pairs, seeds and tuning) and collects, with its
// onTick hook, everything the plan's §1 table needs:
//   totals per match, rates per displayed 90 minutes (the clock is compressed: a 150 s half shows 45'),
//   and proportions (goals per shot, pass completion...). The REALISM GATE (D-SIM-5) checks only the
//   proportions, which do not depend on the match length; totals are reported against real values for the
//   SIMULATION mode (D-SIM-1) to come.
//
//   node tools/qa/realism.mjs [--matches 20] [--seed0 1] [--half 150] [--jobs 4] [--pitch huge|1|1.5]
//        [--set gameplay.x.y=v ...] [--round U25] [--out FILE.md] [--json FILE] [--quiet]
//
// Outputs docs/tracking/rounds/<round>/realism.md + .json (default round 'scratch'); exit 1 when the gate fails.
// Real values and bands: docs/research/sim-realism-sources.md (§C) and the plan's §R0.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadAll, pairFor, runFunMatch } from './fun.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const PITCH = await imp('src/game/pitch.js');
const { gameMinute } = await imp('src/game/rules.js');
const { attackGoalY } = await imp('src/game/common.js');

const SHOT_TYPES = new Set(['shot', 'chip', 'volley', 'header', 'penalty']);   // U29: penalties are attempts too
const ATTEMPT_M = 40, ATTEMPT_VOLLEY_M = 25, ATTEMPT_WIDE_M = 7;   // U28: a shot / chip from farther, or a volley from beyond 25 m, is a long ball or a clearance; a header counts inside the box
// U43 (P46, D-U43-2): 'punt' = goal kicks and keeper punts, which Opta counts as passes (and long balls)
const PASS_TYPES = new Set(['pass', 'lob', 'cross', 'gkthrow', 'throwin', 'throw', 'punt']);
const SET_PIECES = new Set(['corner', 'freekick', 'penalty', 'throw']);
const SET_PIECE_S = 10;            // a goal within 10 s of a set-piece restart (no other restart between) = set-piece goal
const SP_ZONE_M = 40;              // U38 (D-U38-1): a free kick / throw-in taken farther than this from the goal it attacks (× pitch length / 110 m) is a midfield restart (open play), as real set-piece stats count
const LONG_M = 32;                 // real "long ball" threshold (Opta: 32 m / 35 yd)
const PRESS_M = 3;                 // an opponent within 3 m of the passer at the kick = pass under pressure
const SPRINT_KMH = 25;             // a sprint = above 25 km/h (real tracking threshold)
const PASS_BINS = [10, 20, 32];    // pass length buckets: <10, 10-20, 20-32, >=32 m

/** Band check helper: value within [lo, hi]. */
const band = (v, lo, hi) => ({ value: r3(v), target: `${lo}–${hi}`, pass: v >= lo && v <= hi });
const r3 = (v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : v);
const div = (a, b) => (b ? a / b : 0);

/** Run one match with the realism collector. */
export function runRealismMatch(T, teams, o) {
  const x = {
    restarts: { throw: 0, corner: 0, goalkick: 0, freekick: 0, penalty: 0, kickoff: 0 },
    shotZone: { six: [0, 0], box: [0, 0], out: [0, 0] },      // [shots, goals]
    passBin: [[0, 0], [0, 0], [0, 0], [0, 0]], pressed: [0, 0], free: [0, 0], longAll: 0, passAll: 0,
    goalMin: [0, 0, 0, 0, 0, 0], setPieceGoals: 0, ownGoals: 0, openGoals: 0, homeGoals: 0, awayGoals: 0,
    attempts: 0, attemptsIn: 0, attemptsOn: 0, attNearSum: 0, attTight: 0, attFree: 0, attBlockers: 0, attBlocked: 0, attType: {}, attReb: 0, attSP: 0, lastAttTick: [-1e9, -1e9], foulKind: {}, cardWhy: {}, possN: 0, lossThird: [0, 0, 0], lossHow: {}, throwHow: {}, passFail: {}, gainRecv: {}, lobAll: {}, lobFail: {}, lobWhere: {}, lobLand: {}, foulSub: {}, pOwnT: -1, pOwnTick: -1e9, lastTackleTick: -1e9, entry: null, entryOut: {}, spGoalKind: {}, spGoalHow: {}, cornerHow: {}, spDg: -1, pLastTouch: -1, kAny: null, boxEntries: 0, entryBehind: 0, entryHow: {}, entryAge: [0, 0, 0, 0], possT0: 0, pingPong: [0, 0, 0], lastLoss: [-1e9, -1e9], possTeam: -1, inBox: [0, 0], attAimIn: 0, attList: [], attSpin: [], goalList: [], lastKick: [null, null], liveS: 0, playS: 0, dist: 0, walkS: 0, fastS: 0, playerS: 0, sprints: 0, topKmh: 0, topKmhSum: 0,
  };
  const n = 22, wasSprint = new Uint8Array(n), top = new Float64Array(n);
  let lastShot = [null, null];                   // per team: { zone, tick }
  let restart = null;                            // { kind, playTick }
  let pass = null;                               // { team, x0, y0, pressed }
  let prevPhase = '';
  const kickZone = [null, null], prevShots = [0, 0];
  const CURL_M = T.ai?.carrier?.curlMaxBend_m ?? 0;
  let pendAtt = null;
  const onAtt = [-1, -1], prevOnT = [0, 0];      // U29: attempt row awaiting the sim's on-target count (goal / save), per team                            // U29: an attempt whose next touch may be an outfield opponent (blocked)
  const endPass = (ok, bx, by, why = '') => {
    if (!pass) return;
    const d = Math.hypot(bx - pass.x0, by - pass.y0), k = d < PASS_BINS[0] ? 0 : d < PASS_BINS[1] ? 1 : d < PASS_BINS[2] ? 2 : 3;
    x.passAll++; if (d >= LONG_M) x.longAll++;
    x.passBin[k][0]++; if (ok) x.passBin[k][1]++;
    const pr = pass.pressed ? x.pressed : x.free; pr[0]++; if (ok) pr[1]++;
    // U34 (P25): why a pass failed — type, how (opp touch / opp gain / out / foul / offside / goal), where along
    // passer → receiver (at the foot < 0.4, middle, at the receiver ≥ 0.85), receiver marked at the kick, pressed passer
    // U41 (P42): lofted passes by the receiver's freedom at the kick (<3 / 3-6 / 6 m+) and length; on a failure
    // also the receiver's distance to the ball when it was lost (lobAll / lobFail)
    if (pass.type === 'lob' && pass.r >= 0) {
      const lk = (pass.land ?? 'noBounce') + (ok ? ' ok' : ' fail'); x.lobLand[lk] = (x.lobLand[lk] ?? 0) + 1;
      const kb = 'f' + (pass.rf < 3 ? '<3' : pass.rf < 6 ? '3-6' : '6+') + ' d' + (pass.dR < 25 ? '<25' : pass.dR < 40 ? '25-40' : '40+');
      x.lobAll[kb] = (x.lobAll[kb] ?? 0) + 1;
      if (!ok && why) {
        const q = pass.q, rd = Math.hypot(q.x - bx, q.y - by);
        x.lobFail[kb] = (x.lobFail[kb] ?? 0) + 1;
        const kr = why + ' rd' + (rd < 2 ? '<2' : rd < 5 ? '2-5' : rd < 10 ? '5-10' : '10+');
        x.lobWhere[kr] = (x.lobWhere[kr] ?? 0) + 1;
      }
    }
    if (!ok && why) {
      const f = pass.dR > 0.5 ? d / pass.dR : 9, where = f < 0.4 ? 'foot' : f < 0.85 ? 'lane' : 'recv';
      const k = pass.type + ' ' + why + ' ' + where + (pass.mk ? ' mk' : '') + (pass.pressed ? ' pr' : '');
      x.passFail[k] = (x.passFail[k] ?? 0) + 1;
    }
    pass = null;
  };
  // U36 (P30): how a box entry ends — the first of: an attempt, a foul, the ball out, offside, the other team owning it (loss), 20 s
  const endEntry = (k) => { if (!x.entry) return; x.entryOut[k] = (x.entryOut[k] ?? 0) + 1; x.entry = null; };
  const m = runFunMatch(T, teams, { ...o, onTick(st, evs, sim) {
    const dt = sim.dt, b = st.ball;
    if (st.phase !== 'halftime' && st.phase !== 'end') x.liveS += dt;
    // U44 (P48): a CPU lofted pass's first bounce: receiver / nearest opponent distance to the ball there
    if (pass && pass.type === 'lob' && pass.q && pass.land === undefined && b.owner < 0 && b.z < 0.3 && st.tick - pass.tick > 20) {
      let od = 1e9;
      for (let j = 0; j < st.players.length; j++) { const o2 = st.players[j]; if (o2.team !== pass.team && !o2.sentOff) od = Math.min(od, Math.hypot(o2.x - b.x, o2.y - b.y)); }
      const rd = Math.hypot(pass.q.x - b.x, pass.q.y - b.y), bk = (v) => (v < 2 ? '<2' : v < 5 ? '2-5' : v < 10 ? '5-10' : '10+');
      pass.land = 'r' + bk(rd) + (od < rd ? ' oppNearer' : ' rcvNearer');
    }
    for (const e of evs) {
      if (e.kind === 'phase') {
        if (e.phase in x.restarts && e.prev !== e.phase) x.restarts[e.phase]++;
        if (SET_PIECES.has(e.phase) && st.restart) x.spDg = Math.round(Math.hypot(st.restart.x - PITCH.CX, st.restart.y - attackGoalY(st.restart.team, st.half)));   // U38: dg = restart spot to the goal it attacks (m)
        if (e.phase === 'play' && SET_PIECES.has(e.prev)) restart = (e.prev === 'freekick' || e.prev === 'throw') && x.spDg >= SP_ZONE_M * PITCH.LENGTH / 110 ? null : { kind: e.prev, tick: st.tick, dg: x.spDg };
        else if (e.phase === 'play') restart = null;
      } else if (e.kind === 'kick') {
        if (restart) { restart.n = (restart.n ?? 0) + 1; if (restart.n === 1) restart.t1 = e.type; }   // U45 (P50): kicks since the restart
        const p = st.players[e.by];
        x.lastKick[p.team] = [e.type, Math.round(Math.abs(attackGoalY(p.team, st.half) - p.y) * 10) / 10, st.tick, e.by];
        const kPrev = x.kAny;   // U53 (P65): the kick before this one (what a header / shot came from)
        x.kAny = [e.type, st.tick, e.by, p.team];
        if (pass) endPass(p.team === pass.team, p.x, p.y, 'touch');
        if (SHOT_TYPES.has(e.type)) {
          // zone by the kicker's spot relative to the goal he attacks; counted below when the sim counts the shot
          const gy = attackGoalY(p.team, st.half), dy = Math.abs(gy - p.y), dx = Math.abs(p.x - PITCH.CX);
          kickZone[p.team] = dy <= PITCH.GOAL_AREA.depth && dx <= PITCH.GOAL_AREA.width / 2 ? 'six'
            : dy <= PITCH.PENALTY_BOX.depth && dx <= PITCH.PENALTY_BOX.width / 2 ? 'box' : 'out';
          // U28 (D-U28-3): every attempt, as real stats count them: a shot / chip within ATTEMPT_M of the goal it attacks,
          // a volley within ATTEMPT_VOLLEY_M, a header inside the box; heading at the goal line within ATTEMPT_WIDE_M of a post, moving toward that goal line. The sim's own count (aux.shots)
          // keeps only balls heading within 2 m of the mouth, so wide efforts were missing from shots
          const off0 = (gy - b.y) * b.vy > 0 ? Math.abs(b.x + (b.vx * (gy - b.y)) / b.vy - PITCH.CX) : 1e9, off = b.spin ? Math.max(0, off0 - Math.abs(b.spin) * CURL_M) : off0, toward = off < PITCH.GOAL.halfWidth + ATTEMPT_WIDE_M;   // U29: a curled shot bends back up to CURL_M
          if (toward && (e.type === 'header' ? kickZone[p.team] !== 'out' : dy <= (e.type === 'volley' ? ATTEMPT_VOLLEY_M : ATTEMPT_M))) {
            if (x.entry && x.entry.t === p.team) endEntry('attempt:' + e.type);
            x.attempts++; if (kickZone[p.team] !== 'out') x.attemptsIn++; if (off0 < PITCH.GOAL.halfWidth) x.attAimIn++;   // U29: on target = the sim's goal / save count below (aimed inside at the kick = diagnostic)
            // U29 (P10): pressure on the shooter — nearest outfield opponent, and outfield opponents inside the
            // triangle shooter → posts (could block the shot)
            let near = 1e9, blk = 0;
            for (let j = 0; j < n; j++) {
              const q = st.players[j]; if (q.team === p.team || q.sentOff || j % 11 === 0) continue;
              near = Math.min(near, Math.hypot(q.x - p.x, q.y - p.y));
              const f = (q.y - p.y) / (gy - p.y);
              if (f > 0 && f < 1) { const cx = p.x + (PITCH.CX - p.x) * f, hw = (PITCH.GOAL.halfWidth + 0.5) * f + 0.5; if (Math.abs(q.x - cx) < hw) blk++; }
            }
            x.attNearSum += near; if (near < 2) x.attTight++; if (near > 5) x.attFree++; x.attBlockers += blk;
            pendAtt = { team: p.team, tick: st.tick, by: e.by };
            x.attType[e.type] = (x.attType[e.type] ?? 0) + 1;
            if (st.tick - x.lastAttTick[p.team] < 180) x.attReb++;
            x.lastAttTick[p.team] = st.tick;
            // U29 diagnostics: one row per attempt [type, zone, dist m, nearest opp m, blockers, set piece kind | '', off m, goal 0/1, tick]
            onAtt[p.team] = x.attList.length; x.attSpin.push(b.spin ? 1 : 0);
            x.attList.push([e.type, kickZone[p.team], Math.round(dy * 10) / 10, Math.round(near * 10) / 10, blk, restart && (st.tick - restart.tick) * dt <= SET_PIECE_S ? restart.kind : '', Math.round(off * 10) / 10, 0, st.tick, p.team, 0,
              // U37 (P32): ball speed m/s, keeper: metres off his line, lateral gap to where the ball crosses the line, act
              ...(() => { const gk = st.players[(1 - p.team) * 11], cx = (gy - b.y) * b.vy > 0 ? b.x + (b.vx * (gy - b.y)) / b.vy : b.x;
                return [Math.round(Math.hypot(b.vx, b.vy) * 10) / 10, Math.round(Math.abs(gk.y - gy) * 10) / 10, Math.round(Math.abs(gk.x - cx) * 10) / 10, gk.act]; })(),
              // U53 (P65): the previous kick: type, by a team-mate (1) / opponent (0), seconds before
              kPrev ? kPrev[0] : '', kPrev ? (kPrev[3] === p.team ? 1 : 0) : -1, kPrev ? Math.round((st.tick - kPrev[1]) * dt * 10) / 10 : -1]);
            if (restart && (st.tick - restart.tick) * dt <= SET_PIECE_S) { x.attSP++; x.attType['sp_' + restart.kind] = (x.attType['sp_' + restart.kind] ?? 0) + 1; }
          }
        } else if (PASS_TYPES.has(e.type)) {
          let near = 1e9;
          for (let j = 0; j < n; j++) { const q = st.players[j]; if (q.team === p.team || q.sentOff) continue; near = Math.min(near, Math.hypot(q.x - p.x, q.y - p.y)); }
          const r = st.aux.passTo, q = r >= 0 ? st.players[r] : null;
          let mk = 0; if (q) for (let j = 0; j < n; j++) { const o2 = st.players[j]; if (o2.team !== p.team && !o2.sentOff && Math.hypot(o2.x - q.x, o2.y - q.y) < 2) mk = 1; }
          pass = { team: p.team, x0: p.x, y0: p.y, pressed: near <= PRESS_M, type: e.type, dR: q ? Math.hypot(q.x - p.x, q.y - p.y) : 0, mk, r, q, tick: st.tick, v: Math.round(Math.hypot(b.vx, b.vy)),
            // U41 (P42): lofted pass: the receiver's nearest opponent at the kick
            rf: q && e.type === 'lob' ? (() => { let f = 1e9; for (let j = 0; j < n; j++) { const o2 = st.players[j]; if (o2.team !== p.team && !o2.sentOff) f = Math.min(f, Math.hypot(o2.x - q.x, o2.y - q.y)); } return f; })() : 0 };
        }
      } else if (e.kind === 'tackle') {   // U32: tackle events (won / slide)
        const k = (e.slide ? 'slide' : 'stand') + (e.won ? ':won' : ':lost'); x.lossHow['ev ' + k] = (x.lossHow['ev ' + k] ?? 0) + 1; x.lastTackleTick = st.tick;
      } else if (e.kind === 'out' && e.type === 'corner') {   // U38 (P34): why the ball went out over the defenders' goal line
        const k = x.kAny, D = 1 - e.team, lt = b.lastTouch, ltK = lt >= 0 && lt % 11 === 0 ? 'gk' : 'out';
        const how = k && st.tick - k[1] < 240 ? (k[3] === D ? (lt === k[2] ? 'def kick:' : 'def touch-after:') + k[0] : 'deflect ' + ltK + ':' + k[0]) : 'loose ' + ltK;
        x.cornerHow[how] = (x.cornerHow[how] ?? 0) + 1;
      } else if (e.kind === 'out' && e.type === 'throw') {   // U32: why the ball went out over the touchline (conceding team = 1 − e.team)
        const L = 1 - e.team, k = x.kAny;
        const how = x.pOwnT === L && st.tick - x.pOwnTick < 20 ? 'carry' : k && st.tick - k[1] < 240 ? (k[3] === L ? (k[2] === x.pLastTouch ? 'kick:' : 'touch-after:') + k[0] : 'deflect:' + k[0]) : 'loose';
        // U36 (P28): a loose ball — seconds since anybody owned it, since a tackle event, and who owned it last
        let h2 = how;
        if (how === 'loose') { const so = (st.tick - x.pOwnTick) / 60, stk = (st.tick - x.lastTackleTick) / 60; h2 = 'loose' + (stk < 2 ? ':tackle' : '') + (so < 1 ? ' own<1s' : so < 4 ? ' own1-4s' : ' own>4s') + (x.pOwnT === L ? ' L' : ' O'); }
        const tag = (L === x.possTeam ? 'att ' : 'def ') + h2; x.throwHow[tag] = (x.throwHow[tag] ?? 0) + 1;
      } else if (e.kind === 'card') {
        const k = e.color + ':' + e.why; x.cardWhy[k] = (x.cardWhy[k] ?? 0) + 1;
      }
      if (e.kind === 'foul') { const k = 'k' + (sim.foulKind ?? '?') + (e.penalty ? ':pen' : ''); x.foulKind[k] = (x.foulKind[k] ?? 0) + 1; }
      // U35 (P27): standing fouls by subtype (1 front charge, 2 side, 3 behind, 4 tug, 5 contest), third of the pitch
      // (from the fouling side: own / mid / opp) and whether the victim was dribbling (owner) or receiving
      if (e.kind === 'foul' && sim.foulKind === 1) {
        const q = st.players[e.by], dep = 1 - Math.abs(e.y - attackGoalY(q.team, st.half)) / PITCH.LENGTH;
        const k = 's' + (sim.foulSub ?? 0) + (dep < 1 / 3 ? ' own' : dep < 2 / 3 ? ' mid' : ' opp') + (q.ctrl >= 0 ? ' hum' : '');
        x.foulSub[k] = (x.foulSub[k] ?? 0) + 1;
      }
      if (x.entry) {
        if (e.kind === 'foul') endEntry(st.players[e.by].team === x.entry.t ? 'foul by att' : e.penalty ? 'fouled:pen' : 'fouled');
        else if (e.kind === 'offside') endEntry('offside');
        else if (e.kind === 'out') endEntry('out:' + e.type + (e.team === x.entry.t ? ':ours' : ''));
        else if (e.kind === 'goal') endEntry('goal-other');
      }
      if (e.kind === 'out' || e.kind === 'foul' || e.kind === 'offside') {
        endPass(false, b.x, b.y, e.kind);
      } else if (e.kind === 'goal') {
        endPass(false, b.x, b.y, 'goal');
        const min = gameMinute(st, T); x.goalMin[Math.min(5, Math.floor(min / 15))]++;
        if (e.team === 0) x.homeGoals++; else x.awayGoals++;
        if (e.own) x.ownGoals++;
        const ls = lastShot[e.team];
        if (!e.own && ls && st.tick - ls.tick <= 4 * 60) x.shotZone[ls.zone][1]++;
        { const lk = x.lastKick[e.team], lt = b.lastTouch; x.goalList.push([e.own ? 1 : 0, lk ? lk[0] : '', lk ? lk[1] : -1, lk ? st.tick - lk[2] : -1, lt >= 0 ? (st.players[lt].team === e.team ? (lt === (lk && lk[3]) ? 'kicker' : 'mate') : (lt % 11 === 0 ? 'gk' : 'opp')) : '']); }
        if (!e.own) { for (let k = x.attList.length - 1; k >= 0; k--) { const a = x.attList[k]; if (a[9] !== e.team) continue; if (st.tick - a[8] <= 4 * 60) a[7] = 1; break; } }
        if (restart && (st.tick - restart.tick) * dt <= SET_PIECE_S) { x.setPieceGoals++; { const kk = restart.kind + (restart.dg < 0 ? '' : restart.dg < 25 ? ' <25m' : restart.dg < 40 ? ' 25-40m' : ' 40m+'); x.spGoalKind[kk] = (x.spGoalKind[kk] ?? 0) + 1; }
          // U45 (P50): a free-kick / corner goal: direct (the restart kick itself) or the n-th kick after it, and the first kick's type
          if (restart.kind === 'freekick' || restart.kind === 'corner') { const n = restart.n ?? 0, kh = restart.kind + (restart.dg < 25 ? ' <25m' : ' 25-40m') + (n === 0 ? ' direct' : n === 1 ? ' 1st after' : ' 2+ after') + ' (' + (restart.t1 ?? '-') + ')'; x.spGoalHow[kh] = (x.spGoalHow[kh] ?? 0) + 1; } } else x.openGoals++;   // U38: by restart kind
        lastShot = [null, null];
      }
    }
    for (let t = 0; t < 2; t++) {   // U29: an attempt is on target when the sim counts one for its team (goal or save) within 4 s
      const ot = st.aux[`onTgt${t}`] ?? 0;
      if (ot > prevOnT[t] && onAtt[t] >= 0) { const a = x.attList[onAtt[t]]; if (st.tick - a[8] <= 240) { x.attemptsOn++; a[10] = 1; } onAtt[t] = -1; }
      prevOnT[t] = ot;
    }
    for (let t = 0; t < 2; t++) {   // a shot = the sim's own count (aux.shots0/1), zone of that team's last shot-type kick
      const sh = st.aux[`shots${t}`] ?? 0;
      if (sh > prevShots[t]) { const zone = kickZone[t] ?? 'out'; x.shotZone[zone][0] += sh - prevShots[t]; lastShot[t] = { zone, tick: st.tick }; }
      prevShots[t] = sh;
    }
    if (pendAtt) {   // U29: blocked = the next touch within 1 s is an outfield opponent's
      const lt = b.lastTouch;
      if (st.tick - pendAtt.tick > 60 || st.phase !== 'play') pendAtt = null;
      else if (lt >= 0 && lt !== pendAtt.by) { const q = st.players[lt]; if (q.team !== pendAtt.team && lt % 11 !== 0) x.attBlocked++; pendAtt = null; }
    }
    // U39 (P39): an opponent gains a ground pass: receiver's distance to the ball, time since the kick, ball speed at the kick
    if (b.owner >= 0 && pass && pass.type === 'pass' && pass.r >= 0 && st.players[b.owner].team !== pass.team) {
      const q = st.players[pass.r], rd = Math.hypot(q.x - b.x, q.y - b.y), ts = (st.tick - pass.tick) * sim.dt;
      const k = 'rd' + (rd < 2 ? '<2' : rd < 5 ? '2-5' : rd < 10 ? '5-10' : '10+') + ' t' + (ts < 1 ? '<1' : ts < 2 ? '1-2' : '2+') + ' v' + (pass.v < 12 ? '<12' : pass.v < 16 ? '12-16' : '16+');
      x.gainRecv[k] = (x.gainRecv[k] ?? 0) + 1;
    }
    if (b.owner >= 0 && pass) endPass(st.players[b.owner].team === pass.team, b.x, b.y, 'gain');
    if (st.phase === 'play' && b.owner >= 0) {   // U30 diagnostics: possessions (owner team changes in play), where the loser lost it, box entries
      const t = st.players[b.owner].team;
      if (t !== x.possTeam) {
        if (x.possTeam >= 0) { const og = attackGoalY(1 - x.possTeam, st.half), d = Math.abs(b.y - og) / PITCH.LENGTH; x.lossThird[d < 1 / 3 ? 0 : d < 2 / 3 ? 1 : 2]++; }
        if (x.possTeam >= 0) {   // U30: ping-pong = this team lost the ball < 3 s ago (a 50/50 lost and won back); zone = third of t's own half … attack
          x.lastLoss[x.possTeam] = st.tick;
          { const L = x.possTeam, k = x.kAny;   // U32: how team L lost it
            const how = x.pOwnT === L && st.tick - x.pOwnTick < 6 ? 'steal' : k && k[3] === L && st.tick - k[1] < 300 ? (x.pLastTouch >= 0 && x.pLastTouch !== k[2] && st.players[x.pLastTouch].team === L ? 'control-after:' + k[0] : 'kick:' + k[0]) : 'loose';
            x.lossHow[how] = (x.lossHow[how] ?? 0) + 1;
            if (x.entry && x.entry.t === L) endEntry('lost:' + how.replace(/:.*/, '')); }
          if (st.tick - x.lastLoss[t] < 180) { const d = Math.abs(b.y - attackGoalY(1 - t, st.half)) / PITCH.LENGTH; x.pingPong[d < 1 / 3 ? 0 : d < 2 / 3 ? 1 : 2]++; }
        }
        x.possTeam = t; x.possN++; x.possT0 = st.tick;
      }
      const gy = attackGoalY(t, st.half), ib = Math.abs(gy - b.y) <= PITCH.PENALTY_BOX.depth && Math.abs(b.x - PITCH.CX) <= PITCH.PENALTY_BOX.width / 2 ? 1 : 0;
      if (ib && !x.inBox[t]) {
        x.boxEntries++;
        let nb = 0; const og = attackGoalY(t, st.half);   // outfield defenders between the ball and their goal line
        for (let j = (1 - t) * 11 + 1; j < (1 - t) * 11 + 11; j++) { const q = st.players[j]; if (!q.sentOff && Math.abs(q.y - og) < Math.abs(b.y - og)) nb++; }
        x.entryBehind += nb;
        const age = (st.tick - x.possT0) * dt; x.entryAge[age < 5 ? 0 : age < 10 ? 1 : age < 20 ? 2 : 3]++;
        const lk = x.lastKick[t], how = lk && st.tick - lk[2] < 300 ? (lk[3] === b.owner ? 'dribble' : lk[0]) : 'carry';
        x.entryHow[how] = (x.entryHow[how] ?? 0) + 1;
        if (!x.entry) x.entry = { t, tick: st.tick };
      }
      x.inBox[t] = ib; x.inBox[1 - t] = 0;
    }
    if (st.phase !== 'play') { x.inBox[0] = 0; x.inBox[1] = 0; }
    if (x.entry && st.tick - x.entry.tick > 1200) endEntry('timeout');
    if (st.phase === 'play') {
      x.playS += dt;
      for (let j = 0; j < n; j++) {
        const p = st.players[j]; if (j % 11 === 0 || p.sentOff) continue;
        const v = Math.hypot(p.vx, p.vy), kmh = v * 3.6;
        x.dist += v * dt; x.playerS += dt; x.walkS += v < 2 ? dt : 0; x.fastS += v > 25 / 3.6 ? dt : 0;
        const legs = p.act === 'idle' || p.act === 'run' || p.act === 'dribble';   // running only: slides, dives and knock-backs are not top speed
        if (legs && kmh > top[j]) top[j] = kmh;
        const s = legs && kmh > SPRINT_KMH ? 1 : 0; if (s && !wasSprint[j]) x.sprints++; wasSprint[j] = s;
      }
    }
    if (b.owner >= 0) { x.pOwnT = st.players[b.owner].team; x.pOwnTick = st.tick; }
    x.pLastTouch = b.lastTouch;
    prevPhase = st.phase;
  } });
  let tsum = 0, tn = 0;
  for (let j = 0; j < n; j++) { if (j % 11 === 0) continue; tsum += top[j]; tn++; if (top[j] > x.topKmh) x.topKmh = top[j]; }
  x.topKmhSum = tsum / Math.max(1, tn);
  return { ...m, realism: x };
}

/** Sum the per-match collectors and compute the report. */
export function summarizeRealism(list, o = {}) {
  const N = list.length, S = (f) => list.reduce((a, m) => a + f(m), 0);
  const R = (f) => S((m) => f(m.realism));
  const goals = S((m) => m.goals), shots = S((m) => m.shots[0] + m.shots[1]), onT = S((m) => m.onTarget[0] + m.onTarget[1]);
  const saves = S((m) => m.saves[0] + m.saves[1]), fouls = S((m) => m.fouls), yel = S((m) => m.yellows), reds = S((m) => m.reds);
  const att = R((x) => x.attempts ?? 0), attIn = R((x) => x.attemptsIn ?? 0), attOn = R((x) => x.attemptsOn ?? 0);
  const attAim = R((x) => x.attAimIn ?? 0), attNear = R((x) => x.attNearSum ?? 0), attTight = R((x) => x.attTight ?? 0), attFree = R((x) => x.attFree ?? 0), attBlk = R((x) => x.attBlockers ?? 0), attBlocked = R((x) => x.attBlocked ?? 0), attReb = R((x) => x.attReb ?? 0), attSP = R((x) => x.attSP ?? 0), possN = R((x) => x.possN ?? 0), boxEn = R((x) => x.boxEntries ?? 0), entB = R((x) => x.entryBehind ?? 0), lossT = [0, 1, 2].map((k) => R((x) => (x.lossThird ?? [0, 0, 0])[k]));
  const attType = {}; for (const m of list) for (const [k, v] of Object.entries(m.realism.attType ?? {})) attType[k] = (attType[k] ?? 0) + v;
  const offs = S((m) => m.offsides), liveS = R((x) => x.liveS), playS = R((x) => x.playS);
  const passAll = R((x) => x.passAll), passOk = R((x) => x.passBin.reduce((a, b) => a + b[1], 0)), longAll = R((x) => x.longAll);
  const half = o.half ?? 150, per90 = (v) => v / N;   // every match shows 90 minutes
  const rs = (k) => R((x) => x.restarts[k]);
  const zone = (z) => { const s = R((x) => x.shotZone[z][0]), g = R((x) => x.shotZone[z][1]); return { shots: r3(s / N), goals: r3(g / N), conv: r3(div(g, s)), share: r3(div(s, R((x) => x.shotZone.six[0] + x.shotZone.box[0] + x.shotZone.out[0]))) }; };
  const pb = [0, 1, 2, 3].map((k) => { const a = R((x) => x.passBin[k][0]), ok = R((x) => x.passBin[k][1]); return { n: a, comp: r3(div(ok, a)) }; });
  const pr = R((x) => x.pressed[0]), prOk = R((x) => x.pressed[1]), fr = R((x) => x.free[0]), frOk = R((x) => x.free[1]);
  const gm = [0, 1, 2, 3, 4, 5].map((k) => R((x) => x.goalMin[k]));
  const scores = list.map((m) => m.score);
  const spGoals = R((x) => x.setPieceGoals), own = R((x) => x.ownGoals);
  const s = {
    matches: N, halfLength_s: half, pitchScale: PITCH.PITCH_SCALE, pitch_m: [r3(PITCH.WIDTH), r3(PITCH.LENGTH)],
    totals: {   // per match (90 displayed minutes)
      goals: r3(per90(goals)), attempts: r3(per90(att)), attemptsInBox: r3(per90(attIn)), attemptsOnTarget: r3(per90(attOn)), shots: r3(per90(shots)), onTarget: r3(per90(onT)), saves: r3(per90(saves)),
      passes: r3(per90(passAll)), fouls: r3(per90(fouls)), yellows: r3(per90(yel)), reds: r3(per90(reds)), offsides: r3(per90(offs)),
      throwIns: r3(per90(rs('throw'))), corners: r3(per90(rs('corner'))), goalKicks: r3(per90(rs('goalkick'))), freeKicks: r3(per90(rs('freekick'))), penalties: r3(per90(rs('penalty'))),
      ballInPlay_min: r3(90 * div(playS, liveS)),
    },
    perRealMinute: {   // per real minute of match time (the clock is compressed half/45 min)
      shots: r3(div(att, liveS / 60)), simShots: r3(div(shots, liveS / 60)), passes: r3(div(passAll, liveS / 60)), throwIns: r3(div(rs('throw'), liveS / 60)), fouls: r3(div(fouls, liveS / 60)),
      compression: r3(45 * 60 / half),
    },
    ratios: {
      goalsPerShot: r3(div(goals - own, att)), onTargetPerShot: r3(div(attOn, att)),   // U28 (D-U28-3): per attempt; U29: on target = a goal or save the sim counts within 4 s of it
      goalsPerSimShot: r3(div(goals - own, shots)), onTargetPerSimShot: r3(div(onT, shots)),   // U25 definition (aux.shots)
      possession: { possessions: r3(per90(possN)), boxEntries: r3(per90(boxEn)), behindAtEntry: r3(div(entB, boxEn)), lossOwnThird: r3(div(lossT[0], possN)), lossMidThird: r3(div(lossT[1], possN)), lossFinalThird: r3(div(lossT[2], possN)) },
      attemptPressure: { aimedInside: r3(div(attAim, att)), nearM: r3(div(attNear, att)), tightShare: r3(div(attTight, att)), freeShare: r3(div(attFree, att)), blockersPer: r3(div(attBlk, att)), blockedShare: r3(div(attBlocked, att)), reboundShare: r3(div(attReb, att)), setPieceShare: r3(div(attSP, att)), byType: Object.fromEntries(Object.entries(attType).map(([k, v]) => [k, r3(div(v, att))])) },   // U29 diagnostics (no real band)
      savesPerOnTarget: r3(div(saves, onT)),   // the sim's own on-target count (aux.onTgt: shots the keeper had to deal with)
      passCompletion: r3(div(passOk, passAll)), longBallShare: r3(div(longAll, passAll)),
      foulsPerYellow: r3(div(fouls, yel)), setPieceGoalShare: r3(div(spGoals, goals)), ballInPlayShare: r3(div(playS, liveS)),
    },
    shotZones: { six: zone('six'), box: zone('box'), out: zone('out') },
    passes: { byLength_m: { '<10': pb[0], '10-20': pb[1], '20-32': pb[2], '>=32': pb[3] }, pressed: { n: pr, comp: r3(div(prOk, pr)) }, free: { n: fr, comp: r3(div(frOk, fr)) } },
    goalMinutes15: gm, results: {
      draws: r3(scores.filter((a) => a[0] === a[1]).length / N), nilNil: r3(scores.filter((a) => a[0] + a[1] === 0).length / N),
      homeWins: r3(scores.filter((a) => a[0] > a[1]).length / N), awayWins: r3(scores.filter((a) => a[0] < a[1]).length / N),
      homeGoals: r3(R((x) => x.homeGoals) / N), awayGoals: r3(R((x) => x.awayGoals) / N),
    },
    physical: {
      metresPerRealMin: r3(div(R((x) => x.dist), R((x) => x.playerS) / 60)),
      sprintsPerRealMin: r3(div(R((x) => x.sprints), R((x) => x.playerS) / 60)),
      walkShare: r3(div(R((x) => x.walkS), R((x) => x.playerS))), over25kmhShare: r3(div(R((x) => x.fastS), R((x) => x.playerS))),
      topKmhMean: r3(R((x) => x.topKmhSum) / N), topKmhMax: r3(Math.max(...list.map((m) => m.realism.topKmh))),
    },
    notModelled: ['substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only)'],
  };
  const g = s.ratios, last = gm[4] + gm[5], first = gm[0] + gm[1];
  s.gate = {   // D-SIM-5: the proportions of the plan's §R0 (real football, docs/research/sim-realism-sources.md §C)
    goalsPerShot: band(g.goalsPerShot, 0.09, 0.13),
    onTargetPerShot: band(g.onTargetPerShot, 0.30, 0.40),
    savesPerOnTarget: band(g.savesPerOnTarget, 0.65, 0.75),
    passCompletion: band(g.passCompletion, 0.78, 0.86),
    longBallShare: band(g.longBallShare, 0.08, 0.16),
    foulsPerYellow: band(g.foulsPerYellow, 4.5, 7.5),
    setPieceGoalShare: band(g.setPieceGoalShare, 0.15, 0.30),
    lateGoals: { value: `${last} in 60-90' vs ${first} in 0-30'`, target: 'more in the last third', pass: last > first },
  };
  s.gatePassed = Object.values(s.gate).filter((v) => v.pass).length;
  s.pass = s.gatePassed === Object.keys(s.gate).length;
  s.real = {   // reference values per 90 min (docs/research/sim-realism-sources.md), shown next to the totals
    goals: '2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED)', attempts: '25-30 (shots of every kind)', shots: 'sim count: within 2 m of the mouth', onTarget: '8-10', passes: '850-945', fouls: '21-30', yellows: '3-5',
    offsides: '3-4', throwIns: '35-45', corners: '9.5-10.6', ballInPlay_min: '55-59', metresPerRealMin: '110-128 (10-11.5 km / 90 min)', walkShare: '~0.4-0.5 (walking / standing, < 7 km/h)', over25kmhShare: '~0.02-0.03', topKmh: '32-35 (max ~37)',
  };
  return s;
}

/** Markdown report (Spanish headings follow the plan; values in the JSON). */
export function realismMarkdown(s, argStr) {
  const L = [`# Realism probe (U25 / R0)`, '', `\`node tools/qa/realism.mjs ${argStr}\` — ${s.matches} matches, half ${s.halfLength_s} s (clock ×${s.perRealMinute.compression}), pitch ${s.pitch_m.join(' × ')} m (×${s.pitchScale}).`, ''];
  L.push('## Gate (proportions, D-SIM-5)', '', '| Ratio | Value | Real band | Pass |', '|---|---|---|---|');
  for (const [k, v] of Object.entries(s.gate)) L.push(`| ${k} | ${v.value} | ${v.target} | ${v.pass ? 'yes' : '**no**'} |`);
  L.push('', `Gate: ${s.gatePassed}/${Object.keys(s.gate).length}.`, '', '## Totals per match (90 displayed minutes)', '', '| Metric | Value | Real |', '|---|---|---|');
  for (const [k, v] of Object.entries(s.totals)) L.push(`| ${k} | ${v} | ${s.real[k] ?? ''} |`);
  L.push('', '## Per real minute', '', '```', JSON.stringify(s.perRealMinute), '```', '', '## Shot zones (per match; conversion)', '', '| Zone | Shots | Goals | Conversion | Share |', '|---|---|---|---|---|');
  for (const [k, v] of Object.entries(s.shotZones)) L.push(`| ${k} | ${v.shots} | ${v.goals} | ${v.conv} | ${v.share} |`);
  L.push('', '## Passes', '', '```', JSON.stringify(s.passes, null, 1), '```', '', `Goal minutes by 15' (0-15 … 75-90): ${s.goalMinutes15.join(' / ')}`, '', '## Results', '', '```', JSON.stringify(s.results), '```',
    '', '## Physical (outfield, open play)', '', '```', JSON.stringify(s.physical), '```', '', `Not modelled: ${s.notModelled.join('; ')}.`, '');
  return L.join('\n');
}

function parseArgs(argv) {
  const a = { matches: 20, seed0: 1, half: 150, round: 'scratch', jobs: 1, quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = argv[i + 1];
    if (k === '--matches') { a.matches = +v; i++; } else if (k === '--seed0') { a.seed0 = +v; i++; }
    else if (k === '--half') { a.half = +v; i++; } else if (k === '--round') { a.round = v; i++; }
    else if (k === '--out') { a.out = v; i++; } else if (k === '--json') { a.json = v; i++; }
    else if (k === '--jobs') { a.jobs = +v; i++; } else if (k === '--part') { a.part = v.split(',').map(Number); i++; }
    else if (k === '--pitch') { a.pitch = v; i++; } else if (k === '--set') { (a.set ??= []).push(v); i++; }
    else if (k === '--quiet') a.quiet = true;
    else if (k === '--sim') a.sim = true;   // U26: SIMULATION match (aux.sim; real pitch unless --pitch)
  }
  return a;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { T, teams } = loadAll({});
  for (const kv of args.set ?? []) {
    const eq = kv.indexOf('='), keys = kv.slice(0, eq).split('.'); let o = T;
    for (const q of keys.slice(0, -1)) o = o[q];
    let v; try { v = JSON.parse(kv.slice(eq + 1)); } catch { v = kv.slice(eq + 1); } o[keys.at(-1)] = v;
  }
  const pitchScale = args.pitch == null ? (args.sim ? 1 : undefined) : (isNaN(+args.pitch) ? PITCH.pitchPreset(args.pitch).pitchScale : +args.pitch);
  let list = [];
  if (args.jobs > 1 && !args.part) {   // the same split as fun.mjs: every match is a pure function of its seed and pair
    const { spawn } = await import('node:child_process');
    const n = args.matches, per = Math.ceil(n / args.jobs), rest = process.argv.slice(2).filter((x, i, a) => x !== '--jobs' && a[i - 1] !== '--jobs');
    const parts = []; for (let a = 0; a < n; a += per) parts.push([a, Math.min(n, a + per)]);
    const outs = await Promise.all(parts.map(([a, b]) => new Promise((res, rej) => {
      const ch = spawn(process.execPath, [fileURLToPath(import.meta.url), ...rest, '--part', `${a},${b}`, '--quiet'], { stdio: ['ignore', 'pipe', 'inherit'] });
      let buf = ''; ch.stdout.on('data', (d) => { buf += d; });
      ch.on('close', (code) => (code === 0 ? res(JSON.parse(buf)) : rej(new Error(`part ${a},${b} exit ${code}`))));
    })));
    list = outs.flat();
  } else {
    const [k0, k1] = args.part ?? [0, args.matches];
    for (let k = k0; k < k1; k++) {
      const [home, away] = pairFor(teams, k);
      const m = runRealismMatch(T, teams, { seed: args.seed0 + k, home, away, halfLength_s: args.half, pitchScale, tactics: 'auto', offside: true, sim: args.sim });
      list.push({ seed: m.seed, home, away, score: m.score, goals: m.goals, shots: m.shots, onTarget: m.onTarget, saves: m.saves, fouls: m.fouls, yellows: m.yellows, reds: m.reds, offsides: m.offsides, realism: m.realism });
      if (!args.quiet) console.error(`#${k} seed ${m.seed} ${home}-${away} ${m.score.join('-')} shots ${m.shots.join('+')} passes ${m.realism.passAll}`);
    }
  }
  if (args.part) { process.stdout.write(JSON.stringify(list)); return; }
  if (pitchScale) PITCH.setPitchScale(pitchScale);   // U26: the summary reports the pitch the (child) matches ran on
  const s = summarizeRealism(list, { half: args.half });
  const outDir = path.join(ROOT, 'docs/tracking/rounds', args.round); fs.mkdirSync(outDir, { recursive: true });
  const md = args.out ? path.resolve(args.out) : path.join(outDir, 'realism.md'), js = args.json ? path.resolve(args.json) : md.replace(/\.md$/, '.json');
  fs.writeFileSync(md, realismMarkdown(s, process.argv.slice(2).join(' ')));
  fs.writeFileSync(js, JSON.stringify({ args, summary: s, matches: list }, null, 1));
  console.log(JSON.stringify(s, null, 1));
  if (!s.pass) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
