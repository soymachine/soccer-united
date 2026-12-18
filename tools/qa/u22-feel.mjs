#!/usr/bin/env node
// u22-feel.mjs — U22 (owner round 22: match feel). Headless probes on the real sim (Node only).
//
//   node tools/qa/u22-feel.mjs [--matches 8] [--half 150] [--seed0 1] [--kinds thru,loft[,pass]]
//        [--bot pilot|script] [--rcv neutral|steer] [--p 0.12] [--gap 8] [--lane 1|0]
//        [--set gameplay.x.y=v ...] [--json FILE] [--shots | --shots-only]
//
// MATCH (default): team 0 is the "human" side. Its players are driven by
//   --bot pilot (default, U22): the CPU AI plays all 11 of team 0 (the human slot holds no player:
//     the probe releases control every tick), at the same AI level as team 1, so the match is
//     balanced (makeBot loses 0–8 / 0–9 on every level, tools/qa/fun-critic.mjs matches; idle 0–11).
//     When a team-0 carrier is 28+ m from goal with an open lane to a team-mate 3+ m further up within
//     8–40 m, the probe TAKES CONTROL of him (common.setControl) and plays a real human pass from the
//     InputFrames (at most one every --gap s after the last one ended, so the probe passes do not
//     decide the match): THROUGH (Y), LOFTED (B) or tap PASS (A), the bar cycling over f = 0.25 / 0.5 /
//     0.75 / 1.0 with the stick held at the mate; the human pass hands control to the receiver as in
//     play, so the reception is a human reception (receive assist: --rcv neutral; --rcv steer = stick
//     at the ball). Control is released when the pass ends.
//   --bot script: the old scripted human (tests/helpers makeBot) controls one player, as in
//     tools/qa/u11-reception.mjs (kept for comparison; it loses heavily).
// Each probe pass is followed to its end: received by the target / another mate / cut by an
// opponent / out of play / offside / foul.
// RECEPTION (exact, U22): for every kick with a named receiver (aux.passTo; both teams, all types;
// H = a human probe pass, A = team-0 AI, C = team-1 CPU) the probe finds the receiver's FIRST
// RECEPTION WINDOW: the ticks in which the loose ball is within his trap reach on the ground plane
// (trapRcvDist_m / trapMateDist_m / trapDist_m / keeper 1.0 m, the rule possession() uses). For those
// ticks it steps a shadow copy of the match (state.clone) on a second sim whose trap thresholds are 0
// (nobody traps: the ball state after physics and body contacts, before possession) and replays the
// possession() eligibility exactly (height, kicker ignore, no-own window, nearest eligible player,
// relative speed vs the threshold incl. trapRcvBonus for a human-controlled intended receiver).
// The window ends as: took (he owns it), or missed because the ball was too high (z above his trap
// height on every tick), too fast (eligible and nearest but relative speed above his threshold), or
// another player was nearer. Every predicted trap is checked against the real step (fidelity line).
// SHOTS (--shots): grid of SHOOT-bar shots from 16 / 22 / 28 m (centre and 30° angle) at bar
// f 0..1 against the CPU keeper → on target / over / wide / goal.
import fs from 'node:fs';
import { loadData, matchSetup, makeBot } from '../../tests/helpers/sim-harness.mjs';
import { createMatch, createInput, inputFromVector, clone, copyInto } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
import { CX, LENGTH, defendedEnd, objInPenaltyBox } from '../../src/game/pitch.js';
import { attackGoalY, setControl, isScripted, isGK } from '../../src/game/common.js';
import { bpBanned } from '../../src/game/actions.js';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const sets = []; argv.forEach((a, i) => { if (a === '--set') sets.push(argv[i + 1]); });
const applySets = (T) => {
  for (const s of sets) {
    const [path, v] = s.split('='); const ks = path.split('.'); let o = T;
    for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]];
    let val; try { val = JSON.parse(v); } catch { val = v; } o[ks.at(-1)] = val;
  }
  return T;
};
const { T, teams } = loadData();
applySets(T);
// shadow tuning: identical, except that nobody traps (thresholds 0) — only possession() reads these keys
const TS = applySets(loadData().T);
TS.gameplay.dribble.trapRelSpeedByAttr_mps = [0, 0]; TS.gameplay.dribble.trapRcvBonus_mps = 0;
if (TS.gameplay.keeper) TS.gameplay.keeper.bpTrapBonus_mps = 0;
const D = T.gameplay.dribble, C = T.gameplay.controls;
const lerp2 = (a, f) => a[0] + (a[1] - a[0]) * f;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const len = Math.hypot;
const out = { sets };
const KICKER_IGNORE_S = 0.25;   // actions.js

/** possession()'s loose-ball rule on a state after physics (before possession): who is eligible, who would trap. */
function trapScan(st, rcv) {
  const b = st.ball, aux = st.aux, n = st.players.length, j0 = (st.tick & 1) * 11;
  const mD = D.trapMateDist_m ?? D.trapDist_m, rD = D.trapRcvDist_m ?? mD, mZ = D.trapMateMaxZ_m ?? D.ownMaxZ_m;
  let best = -1, bd = 1e9, r = null;
  for (let k = 0; k < n; k++) {
    const j = k + j0 < n ? k + j0 : k + j0 - n;
    const q = st.players[j];
    if (q.sentOff || isScripted(q.act)) continue;
    if (aux.kickId === j && aux.kickT < KICKER_IGNORE_S) continue;
    if (aux.noOwnId === j && aux.noOwnT > 0) continue;
    const d = len(b.x - q.x, b.y - q.y);
    const gkBox = isGK(j) && objInPenaltyBox(q, defendedEnd(q.team, st.half)) && !(aux.bpRule && bpBanned(st, q.team));
    const mate = q.team === b.lastTeam;
    const reach = gkBox ? 1.0 : mate ? (j === aux.passTo ? rD : mD) : D.trapDist_m;
    const maxZ = gkBox ? 2.0 : mate ? mZ : D.ownMaxZ_m;
    if (j === rcv) r = { d, reach, maxZ, gkBox, inReach: d <= reach, zOk: b.z <= maxZ };
    if (d > reach || b.z > maxZ) continue;
    if (d < bd) { bd = d; best = j; }
  }
  if (r) {
    const q = st.players[rcv];
    let thr = lerp2(D.trapRelSpeedByAttr_mps, clamp01((q.attr.dribbling - 1) / 9));
    if (rcv === aux.passTo && b.lastTeam === q.team && q.ctrl >= 0) thr += D.trapRcvBonus_mps ?? 0;
    if (aux.bpRule && isGK(rcv) && bpBanned(st, q.team)) thr += T.gameplay.keeper.bpTrapBonus_mps ?? 0;
    r.thr = thr; r.rv = len(b.vx - q.vx, b.vy - q.vy); r.z = b.z; r.best = best;
    r.gain = best === rcv && (r.gkBox || r.rv <= thr);
  }
  return r;
}

const bucket = () => ({ n: 0, rcv: 0, mate: 0, opp: 0, oppEarly: 0, out: 0, offside: 0, foul: 0, other: 0, v0: 0, vz: 0, dist: 0,
  reached: 0, took: 0, hi: 0, fast: 0, near: 0, minD: 0, flight: 0,
  spN: 0, rcvSpot: 0, oppSpot: 0, oppLane: 0, oppCloser: 0, laneBlk: 0, oppGK: 0, oppV: 0, oppFrac: 0, oppFn: 0, atN: 0, atV: 0, atRd: 0, atT: 0 });
const rcBucket = () => ({ zb: [0, 0, 0, 0], n: 0, reached: 0, took: 0, rcvGot: 0, hi: 0, hiFast: 0, fast: 0, near: 0, z: 0, v: 0, thr: 0, vMiss: 0, thrMiss: 0 });

function runMatches() {
  const n = +opt('matches', 24), half = +opt('half', 150), seed0 = +opt('seed0', 1);
  const kinds = opt('kinds', 'thru,loft').split(','), rcvMode = opt('rcv', 'neutral'), lane = opt('lane', '1') === '1';
  const botMode = opt('bot', 'pilot'), pilot = botMode === 'pilot';
  const gapT = Math.round(+opt('gap', 2) * 60);     // main-match ticks between two probe forks
  const F = [0.25, 0.5, 0.75, 1.0];
  const pairs = [['ENG', 'FRA'], ['BRA', 'ARG'], ['GER', 'ITA'], ['ESP', 'NED']];
  const R = {};       // R[kind][f]: probe-pass outcomes
  const RC = {};      // RC['H thru'] etc.: reception windows of every named-receiver kick
  const goals = [0, 0], scores = [], fid = { checked: 0, agree: 0, gainMiss: 0, ghost: 0 };
  let lcg = 12345, forks = 0, lostCharging = 0;
  const rnd = () => ((lcg = (lcg * 1103515245 + 12345) >>> 0) / 4294967296);
  const shadowSim = createSim(TS), idle = createInput(), inp = createInput();
  let shadow = null, fork = null, forkSim = null;

  // ---- reception windows (shared by the main match and the forks) ----
  const closeRec = (rec, gainer) => {
    const r = (RC[rec.key] ||= rcBucket());
    r.n++; if (gainer === rec.rcv) r.rcvGot++;
    const w = rec.res;
    if (w) {
      r.reached++; r[w.why]++; if (w.why === 'hi' && w.rv > w.thr) r.hiFast++;
      r.z += w.z; r.v += w.rv; r.thr += w.thr;
      if (w.why !== 'took') { r.vMiss += w.rv; r.thrMiss += w.thr; }
      r.zb[w.z <= 0.5 ? 0 : w.z <= 0.85 ? 1 : w.z <= 1.4 ? 2 : 3]++;
    }
  };
  // close a window: took / hi / fast / near; the reported row is the decisive tick
  const finishWin = (rec, took) => {
    const w = rec.win; rec.win = null;
    const why = took ? 'took' : w.fast ? 'fast' : w.near ? 'near' : 'hi';
    const k = took ? w.gainAt ?? w.first : w.fast ?? w.near ?? w.first;
    rec.res = { why, z: k.z, rv: k.rv, thr: k.thr, t: (k.tick - rec.t0) / 60 };
  };
  /** One tick of `st` on `sim` with reception tracking of `open` (records of named-receiver kicks). */
  function advance(st, sim, inputs, open, keyOf) {
    const b = st.ball;
    let need = false;
    if (b.owner < 0 && st.phase === 'play') for (const rec of open) { if (rec.res || rec.rcv < 0) continue; const q = st.players[rec.rcv]; if (len(b.x - q.x, b.y - q.y) < 4) need = true; }
    let scans = null;
    if (need) {
      shadow ||= clone(st);
      copyInto(shadow, st);
      shadowSim.step(shadow, inputs);
      const so = shadow.ball.owner;
      scans = open.map((rec) => (rec.res || rec.rcv < 0 ? null
        : so < 0 ? trapScan(shadow, rec.rcv)
          : so === rec.rcv ? { ...trapScan(shadow, rec.rcv), gain: true, kept: true } : null));   // a keeper's catch (no threshold)
    }
    const ev = sim.step(st, inputs);
    if (scans) open.forEach((rec, k) => {      // fidelity of the shadow + rule replica vs the real step
      const s = scans[k]; if (!s || !s.inReach || s.kept) return;
      fid.checked++;
      const real = st.ball.owner === rec.rcv;
      if (real === s.gain) fid.agree++; else if (s.gain) fid.gainMiss++; else fid.ghost++;
    });
    open.forEach((rec, k) => {
      if (rec.res || rec.rcv < 0) return;
      const s = scans && scans[k], took = st.ball.owner === rec.rcv;
      if (s && (s.inReach || took)) {
        const row = { tick: st.tick, z: s.z, rv: s.rv, thr: s.thr };
        rec.win ||= { first: row };
        if (took) rec.win.gainAt = row;
        else if (s.zOk && s.best === rec.rcv) rec.win.fast ||= row;
        else if (s.zOk) rec.win.near ||= row;
        if (took) finishWin(rec, true);
      } else if (rec.win) finishWin(rec, false);
    });
    for (const e of ev) if (e.kind === 'kick') {
      for (const rec of open.splice(0)) { if (rec.win) finishWin(rec, false); if (rec.rcv >= 0) closeRec(rec, -1); }
      const rcv = st.aux.passTo, key = keyOf(e);
      if (key && e.type !== 'shot' && rcv !== e.by) open.push({ key, rcv, t0: st.tick, by: e.by, win: null, res: null });
    }
    // a receiver named after the kick (human through / strong pass: passTo after the gesture window)
    for (const rec of open) if (rec.rcv < 0 && st.aux.passTo >= 0 && st.ball.lastTouch === rec.by) rec.rcv = st.aux.passTo;
    if (st.ball.owner >= 0 || st.phase !== 'play') {
      for (const rec of open.splice(0)) {
        if (rec.win) finishWin(rec, false);
        if (rec.rcv >= 0) closeRec(rec, st.ball.owner >= 0 ? st.ball.owner : -2);
      }
    }
    return ev;
  }

  // ---- probe pass: should the probe take this team-0 carrier? (open play, far from goal, open lane) ----
  const pick = (state, i) => {
    const p = state.players[i], b = state.ball;
    if (p.team !== 0 || isGK(i) || state.phase !== 'play' || (b.flags & 2)) return null;
    const gy = attackGoalY(p.team, state.half), sg = gy > 1 ? 1 : -1;
    if (len(CX - p.x, gy - p.y) < 28 || rnd() >= +opt('p', 0.2)) return null;
    let best = -1, bs = -1e9;
    for (let j = p.team * 11 + 1; j < p.team * 11 + 11; j++) {
      if (j === i) continue;
      const q = state.players[j]; if (q.sentOff) continue;
      const dd = len(q.x - p.x, q.y - p.y), prog = (q.y - p.y) * sg;
      if (dd < 8 || dd > 40 || prog < 3) continue;
      // a sensible human: only with an open lane (no opponent within 2.5 m of the line to the mate
      // and 8 m beyond him toward goal) and not under pressure (nobody within 3 m of the carrier)
      if (lane) {
        const ex = q.x - p.x, ey = q.y - p.y + sg * 8, el2 = ex * ex + ey * ey;
        let blocked = false;
        for (let o = (1 - p.team) * 11; o < (1 - p.team) * 11 + 11 && !blocked; o++) {
          const r = state.players[o], rx = r.x - p.x, ry = r.y - p.y;
          if (rx * rx + ry * ry < 9) blocked = true;
          const u = Math.max(0, Math.min(1, (rx * ex + ry * ey) / el2));
          if (len(rx - u * ex, ry - u * ey) < 2.5) blocked = true;
        }
        if (blocked) continue;
      }
      const sc = prog - dd * 0.2;
      if (sc > bs) { bs = sc; best = j; }
    }
    return best;
  };

  /** Play one human pass from st (a copy: the main match does not see it) and record its outcome. */
  function probePass(st, i, tgt, kind, f) {
    fork ||= clone(st); forkSim ||= createSim(T);
    copyInto(fork, st);
    const S = fork, b = S.ball, open = [];
    setControl(S, 0, i);
    forks++;
    let holdN = kind === 'pass' ? 1 : Math.max(1, Math.round(f * (C.barTime_s ?? 0.55) * 60)), mode = 1;
    const P = { kind, f, kicked: false, by: i, rcv: -1, rec: null, minD: 1e9 };
    let res = '';
    const keyOf = (e) => (e.by === i && !P.kicked ? `H ${kind}` : null);
    for (let t = 0; t < 900 && !res; t++) {
      const c = S.ctrlOf[0], p = c >= 0 ? S.players[c] : null;
      if (!p) { res = 'other'; break; }
      if (mode === 1) {                          // charge: stick at the target, button held (A: one tap)
        const q = S.players[tgt];
        if (b.owner !== i && !P.kicked) { lostCharging++; return; }   // lost while charging: no pass to judge
        inputFromVector(q.x - p.x, q.y - p.y, kind === 'pass', kind === 'loft', inp, false, kind === 'thru');
        if (--holdN <= 0) mode = 2;
      } else if (mode === 2) {                   // release tick (the bar kick goes on the release)
        const q = S.players[tgt];
        inputFromVector(q.x - p.x, q.y - p.y, false, false, inp);
        mode = 3;
      } else if (rcvMode === 'steer' && b.owner < 0) inputFromVector(b.x + b.vx * 0.35 - p.x, b.y + b.vy * 0.35 - p.y, false, false, inp);
      else { inp.mag = 0; inp.fire = inp.fire2 = inp.shoot = inp.thru = inp.sprint = false; }
      const ev = advance(S, forkSim, [inp, null], open, keyOf);
      let stop = '';
      for (const e of ev) {
        if (e.kind === 'kick') {
          if (!P.kicked && e.by === i) {
            P.kicked = true; P.rec = open.find((r) => r.by === i) ?? null; P.rcv = S.aux.passTo; P.v0 = len(b.vx, b.vy); P.vz = b.vz; P.t0 = S.tick;
            const cc = S.ctl[0]; P.tx = cc.tx; P.ty = cc.ty; P.bx0 = b.x; P.by0 = b.y; P.atT = null;
            if (P.rcv >= 0 && P.tx >= 0) {
              const q = S.players[P.rcv]; P.rcvSpot = len(q.x - P.tx, q.y - P.ty); P.oppSpot = 1e9; P.oppLane = 1e9;
              const ex = P.tx - b.x, ey = P.ty - b.y, el2 = ex * ex + ey * ey;
              for (let o = 11; o < 22; o++) { const r = S.players[o]; if (r.sentOff) continue;
                P.oppSpot = Math.min(P.oppSpot, len(r.x - P.tx, r.y - P.ty));
                const u = Math.max(0, Math.min(1, ((r.x - b.x) * ex + (r.y - b.y) * ey) / el2)); P.oppLane = Math.min(P.oppLane, len(r.x - b.x - u * ex, r.y - b.y - u * ey)); }
            }
            P.dist = P.rcv >= 0 ? len(S.players[P.rcv].x - b.x, S.players[P.rcv].y - b.y) : 0;
          } else if (P.kicked) stop = e.by === P.rcv ? 'other' : e.team === 0 ? 'mate' : 'opp';   // somebody else played it first
        }
        if (P.kicked && (e.kind === 'out' || e.kind === 'offside' || e.kind === 'foul')) stop = e.kind;
      }
      if (!P.kicked) { if (t > 75) { lostCharging++; return; } continue; }
      if (P.rcv < 0 && P.rec && P.rec.rcv >= 0) P.rcv = P.rec.rcv;
      if (P.rcv >= 0 && b.owner < 0) { const q = S.players[P.rcv]; P.minD = Math.min(P.minD, len(b.x - q.x, b.y - q.y)); }
      if (P.kind === 'thru' && P.tx >= 0 && !P.atT && b.owner < 0 && P.rcv >= 0) {
        const ux = P.tx - P.bx0, uy = P.ty - P.by0, L = len(ux, uy) || 1;
        if (((b.x - P.bx0) * ux + (b.y - P.by0) * uy) / L >= L) {
          const q = S.players[P.rcv];
          P.atT = { v: len(b.vx, b.vy), rd: len(q.x - P.tx, q.y - P.ty), t: (S.tick - P.t0) / 60 };
        }
      }
      if (b.owner >= 0) res = b.owner === P.rcv ? 'rcv' : S.players[b.owner].team === 0 ? 'mate' : 'opp';
      else if (stop) res = stop;
      else if (S.phase !== 'play') res = 'other';
      else if (S.tick - P.t0 > 600) res = 'other';
    }
    for (const rec of open.splice(0)) { if (rec.win) finishWin(rec, false); if (rec.rcv >= 0) closeRec(rec, -2); }
    if (!P.kicked) return;
    const r = ((R[kind] ||= {})[f] ||= bucket());
    res ||= 'other';
    if (res === 'opp') { const o = b.owner; r.oppGK += o >= 0 && o % 11 === 0 ? 1 : 0; r.oppV += len(b.vx, b.vy);
      const ux = (P.tx >= 0 ? P.tx : P.bx0) - P.bx0, uy = (P.tx >= 0 ? P.ty : P.by0) - P.by0, L = len(ux, uy);
      if (L > 1) { r.oppFrac += ((b.x - P.bx0) * ux + (b.y - P.by0) * uy) / (L * L); r.oppFn++; } }
    if (P.rcvSpot != null) { r.spN++; r.rcvSpot += P.rcvSpot; r.oppSpot += Math.min(P.oppSpot, 40); r.oppLane += Math.min(P.oppLane, 20); if (P.oppSpot < P.rcvSpot) r.oppCloser++; if (P.oppLane < 1.5) r.laneBlk++; }
    if (P.atT) { r.atN++; r.atV += P.atT.v; r.atRd += P.atT.rd; r.atT += P.atT.t; }
    r.n++; r[res]++; r.v0 += P.v0; r.vz += P.vz; r.dist += P.dist;
    const w = P.rec && P.rec.res;
    if (w) { r.reached++; r[w.why]++; r.flight += w.t; }
    r.minD += Math.min(P.minD, 10);
    if (res === 'opp' && !w) r.oppEarly++;
  }

  // ---- the main matches ----
  let ki = 0;
  for (let m = 0; m < n; m++) {
    const [home, away] = pairs[m % pairs.length];
    const st = createMatch(matchSetup(teams, { seed: seed0 + m, home, away, humans: [{ team: 0 }, null], halfLength_s: half }));
    const sim = createSim(T), base = makeBot(0), open = [];
    const keyOf = (e) => (e.team === 0 ? (pilot ? 'A' : st.players[e.by].ctrl >= 0 ? 'S' : 'A') : 'C') + ' ' + e.type;
    let cool = gapT, ownBy = -1, ownT = 0;
    for (let t = 0; t < 400000 && st.phase !== 'end'; t++) {
      if (pilot && st.ctrlOf[0] >= 0) setControl(st, 0, -1);   // the pilot: the AI plays all 11
      const o = st.ball.owner;
      if (o >= 0 && o === ownBy) ownT++; else { ownBy = o; ownT = 0; }
      if (cool > 0) cool--;
      else if (o >= 0 && ownT >= 6 && st.players[o].team === 0 && (pilot || o === st.ctrlOf[0])) {
        const tgt = pick(st, o);
        if (tgt != null && tgt >= 0) {
          const kind = kinds[ki % kinds.length], f = F[Math.floor(ki / kinds.length) % F.length]; ki++;
          probePass(st, o, tgt, kind, f);
          cool = gapT;
        }
      }
      advance(st, sim, [pilot ? idle : base(st), null], open, keyOf);
    }
    goals[0] += st.score[0]; goals[1] += st.score[1];
    scores.push(`${home} ${st.score[0]}–${st.score[1]} ${away}`);
  }
  const pc = (a, b) => (b ? `${(100 * a / b).toFixed(0)}%` : '-');
  const gm = (goals[0] + goals[1]) / n;
  console.log(`MATCH ${n} × half ${half}s, bot ${botMode}, receiver ${rcvMode}, open lane ${lane}; goals human side ${goals[0]} CPU ${goals[1]} (${gm.toFixed(2)} a match)`);
  console.log(` ${scores.join(' | ')}`);
  console.log(` probe passes: ${forks} forks of the match (${lostCharging} lost while charging, not judged)`);
  console.log(` reception replica vs the real step: ${fid.agree}/${fid.checked} ticks agree (predicted trap not taken ${fid.gainMiss}, unpredicted trap ${fid.ghost})`);
  for (const k of Object.keys(R)) {
    console.log(`\n${k.toUpperCase()}  (f: n | target | other mate | opp (before reach) | out | offside | foul | other || v0 vz dist | first reach: n, took / too high / too fast / other nearer, time to it | min dist)`);
    const tot = bucket();
    for (const fk of Object.keys(R[k]).sort()) {
      const r = R[k][fk];
      for (const x of Object.keys(tot)) tot[x] += r[x];
      line(fk, r);
    }
    line('all', tot);
  }
  function line(fk, r) {
    console.log(` f ${String(fk).padEnd(4)} n ${String(r.n).padStart(3)} | rcv ${pc(r.rcv, r.n).padStart(4)} | mate ${pc(r.mate, r.n).padStart(4)} | opp ${pc(r.opp, r.n).padStart(4)} (${pc(r.oppEarly, r.n)}) | out ${pc(r.out, r.n).padStart(4)} | offs ${pc(r.offside, r.n).padStart(4)} | foul ${pc(r.foul, r.n)} | oth ${pc(r.other, r.n)} || v0 ${(r.v0 / r.n).toFixed(1)} vz ${(r.vz / r.n).toFixed(1)} d ${(r.dist / r.n).toFixed(1)} | reach ${r.reached}: took ${pc(r.took, r.reached)} hi ${pc(r.hi, r.reached)} fast ${pc(r.fast, r.reached)} near ${pc(r.near, r.reached)} t ${(r.flight / Math.max(1, r.reached)).toFixed(2)}s | minD ${(r.minD / r.n).toFixed(1)}`);
    if (r.oppFn || r.atN) console.log(`        opp: GK ${pc(r.oppGK, r.opp)}, ball ${(r.oppV / Math.max(1, r.opp)).toFixed(1)} m/s at the cut, at ${(100 * r.oppFrac / Math.max(1, r.oppFn)).toFixed(0)}% of the way to the spot | ball at the spot: n ${r.atN}, ${(r.atV / Math.max(1, r.atN)).toFixed(1)} m/s after ${(r.atT / Math.max(1, r.atN)).toFixed(2)} s, receiver ${(r.atRd / Math.max(1, r.atN)).toFixed(1)} m from it`);
    if (r.spN) console.log(`        at the kick: receiver ${(r.rcvSpot / r.spN).toFixed(1)} m from the spot, nearest opponent ${(r.oppSpot / r.spN).toFixed(1)} m (closer than him ${pc(r.oppCloser, r.spN)}), opponent within 1.5 m of the ball's line ${pc(r.laneBlk, r.spN)} (mean ${(r.oppLane / r.spN).toFixed(1)} m)`);
  }
  console.log('\nRECEPTION, first window of every named-receiver kick (H probe pass / A team-0 AI / S scripted human / C CPU, kick type: n | reached | took | missed: too high (of those, also faster than his threshold) / too fast / other nearer | mean z, rel. v, threshold at the decisive tick (missed: v / thr) | receiver got it in the end | z at reach)');
  for (const k of Object.keys(RC).sort()) {
    const r = RC[k], rr = r.reached || 1, miss = r.reached - r.took;
    console.log(` ${k.padEnd(12)} n ${String(r.n).padStart(4)} | reached ${pc(r.reached, r.n).padStart(4)} | took ${pc(r.took, r.reached).padStart(4)} | miss ${String(miss).padStart(3)}: hi ${pc(r.hi, miss).padStart(4)} (also fast ${pc(r.hiFast, r.hi)}) fast ${pc(r.fast, miss).padStart(4)} near ${pc(r.near, miss).padStart(4)} | z ${(r.z / rr).toFixed(2)} v ${(r.v / rr).toFixed(1)} thr ${(r.thr / rr).toFixed(1)} (miss ${(r.vMiss / Math.max(1, miss)).toFixed(1)}/${(r.thrMiss / Math.max(1, miss)).toFixed(1)}) | got ${pc(r.rcvGot, r.n).padStart(4)} | z ≤.5 ${pc(r.zb[0], r.reached)} .5-.85 ${pc(r.zb[1], r.reached)} .85-1.4 ${pc(r.zb[2], r.reached)} >1.4 ${pc(r.zb[3], r.reached)}`);
  }
  out.match = { bot: botMode, R, RC, goals, scores, fidelity: fid, forks, lostCharging };
}

function runShots() {
  const F = [0, 0.2, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0], DIST = [16, 22, 28], ANG = [0, 30];
  console.log('\nSHOTS (SHOOT bar f → share on target / over the bar / wide / goal; launch vz, vxy) — 6 trials per cell (2 seeds × 3 aims)');
  const res = {};
  for (const f of F) {
    const row = { n: 0, on: 0, over: 0, wide: 0, goal: 0, vz: 0, v: 0 };
    for (const d of DIST) for (const a of ANG) for (const seed of [3, 4]) for (const aimOff of [-2.5, 0, 2.5]) {
      const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })), sim = createSim(T);
      for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
      st.aux.offRule = 0;
      const gy = attackGoalY(0, st.half);
      const sh = 7, p = st.players[sh], sgn = gy > 1 ? 1 : -1;
      for (let k = 1; k < 11; k++) if (k !== sh) { const q = st.players[k]; q.x = 3 + k; q.y = LENGTH / 2; q.vx = q.vy = 0; }
      for (let k = 12; k < 22; k++) { const q = st.players[k]; q.x = 3 + k - 11; q.y = LENGTH / 2 + 3; q.vx = q.vy = 0; }
      const ar = a * Math.PI / 180;
      p.x = CX + Math.sin(ar) * d; p.y = gy - sgn * Math.cos(ar) * d; p.vx = p.vy = 0; p.act = 'idle';
      const b = st.ball; b.x = p.x; b.y = p.y + sgn * 0.6; b.z = 0; b.vx = b.vy = b.vz = 0; b.owner = sh; b.flags = 0; b.lastTeam = 0; b.lastTouch = sh;
      if (st.ctrlOf[0] >= 0) st.players[st.ctrlOf[0]].ctrl = -1; st.ctrlOf[0] = sh; p.ctrl = 0;
      const tx = CX + aimOff, inp = [createInput(), null];
      const hold = Math.max(1, Math.round(f * (C.barTime_s ?? 0.55) * 60));
      let outc = 'miss', vz = 0, vv = 0;
      for (let t = 0; t < 400; t++) {
        const held = t <= hold;
        inputFromVector(tx - p.x, gy - p.y, false, false, inp[0], held, false);
        const last = { x: b.x, y: b.y, z: b.z };
        const ev = sim.step(st, inp);
        for (const e of ev) {
          if (e.kind === 'kick' && e.by === sh) { vz = b.vz; vv = len(b.vx, b.vy); }
          if (e.kind === 'goal') outc = 'goal';
          if (e.kind === 'save') outc = 'on';
          if (e.kind === 'out') outc = Math.abs(last.y - gy) < 2 && Math.abs(last.x - CX) < 3.66 + 0.4 && last.z > 2.0 ? 'over' : 'wide';
        }
        if (outc !== 'miss') break;
        if (st.ball.owner >= 0 && st.ball.owner !== sh) { outc = 'on'; break; }
      }
      row.n++; row[outc === 'miss' ? 'wide' : outc]++; if (outc === 'goal') row.on++;
      row.vz += vz; row.v += vv;
    }
    res[f] = row;
    console.log(` f ${f.toFixed(2)} hold ${(f * (C.barTime_s ?? 0.55)).toFixed(2)}s | on ${(100 * row.on / row.n).toFixed(0)}% goal ${(100 * row.goal / row.n).toFixed(0)}% over ${(100 * row.over / row.n).toFixed(0)}% wide ${(100 * row.wide / row.n).toFixed(0)}% | vz ${(row.vz / row.n).toFixed(1)} vxy ${(row.v / row.n).toFixed(1)}`);
  }
  out.shots = res;
}

if (!argv.includes('--shots-only')) runMatches();
if (argv.includes('--shots') || argv.includes('--shots-only')) runShots();
if (opt('json')) fs.writeFileSync(opt('json'), JSON.stringify(out, null, 1));
