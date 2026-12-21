#!/usr/bin/env node
// u22-feel.mjs — U22 (owner round 22: match feel). Headless probes on the real sim (Node only).
//
//   node tools/qa/u22-feel.mjs [--matches 8] [--half 150] [--seed0 1] [--kinds thru,loft]
//        [--rcv neutral|steer] [--set gameplay.x.y=v ...] [--json FILE] [--shots] [--recv]
//   U24: --kinds tap (the A pass). U23: --kinds thru,thruhi,loft (thruhi = through pass with SPRINT held = lofted); with kicks.thruPass.free the
//   human aims at a spot --lead m (6) ahead of the runner and charges the bar for its distance (reported by f rounded to 1/4).
//   TRACE=N env: prints the receiver/ball trace of the first N passes (debug).
//
// MATCH (default): a scripted human (team 0, makeBot from tests/helpers for everything else) that,
// with the ball 28+ m from goal and a team-mate 3+ m further up within 8–40 m, plays a THROUGH
// pass (Y) or a LOFTED pass (B) at him with the bar cycling over f = 0.25 / 0.5 / 0.75 / 1.0,
// stick held at the mate while charging; after the release the receiver's stick is neutral
// (receive assist, --rcv neutral) or steers at the ball (--rcv steer). Each such pass is followed
// to its end: received by the target / another mate / cut by an opponent / out of play / offside
// / foul. For the target receiver: his first moment within trap reach of the ball (≤ 1.35 m):
// ball height, speed relative to him, his trap threshold, and whether he took it.
// RECV (also printed): every kick with a named receiver (both teams, all types) → the same first
// reach analysis, grouped by team (H = human team 0, C = CPU) and kick type.
// SHOTS (--shots): grid of SHOOT-bar shots from 16 / 22 / 28 m (centre and 30° angle) at bar
// f 0..1 against the CPU keeper → on target / over / wide / goal.
import fs from 'node:fs';
import { loadData, matchSetup, makeBot } from '../../tests/helpers/sim-harness.mjs';
import { createMatch, createInput, inputFromVector } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
import { CX, LENGTH } from '../../src/game/pitch.js';
import { attackGoalY } from '../../src/game/common.js';
import { thruMeet } from '../../src/game/actions.js';
import { makeBallParams, stepBallP, createContacts } from '../../src/engine/physics/ball.js';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const sets = []; argv.forEach((a, i) => { if (a === '--set') sets.push(argv[i + 1]); });
const { T, teams } = loadData();
for (const s of sets) {
  const [path, v] = s.split('='); const ks = path.split('.'); let o = T;
  for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]];
  let val; try { val = JSON.parse(v); } catch { val = v; } o[ks.at(-1)] = val;
}
const D = T.gameplay.dribble, C = T.gameplay.controls;
const lerp2 = (a, f) => a[0] + (a[1] - a[0]) * f;
const len = Math.hypot;
const out = { sets };

/** Trap threshold (m/s) of player q for the current ball, as actions.possession computes it. */
function trapThr(st, j) {
  const q = st.players[j], a = st.aux, b = st.ball;
  let thr = lerp2(D.trapRelSpeedByAttr_mps, Math.min(1, Math.max(0, (q.attr.dribbling - 1) / 9)));
  if (j === a.passTo && b.lastTeam === q.team && q.ctrl >= 0) thr += D.trapRcvBonus_mps ?? 0;
  return thr;
}

const bucket = () => ({ n: 0, rcv: 0, mate: 0, opp: 0, oppEarly: 0, oppNear: 0, out: 0, offside: 0, foul: 0, other: 0, v0: 0, vz: 0, dist: 0,
  reached: 0, gainedAtReach: 0, hi: 0, fast: 0, both: 0, near: 0, minD: 0, flight: 0, rcvGap: 0,
  spN: 0, rcvSpot: 0, oppSpot: 0, oppLane: 0, oppCloser: 0, laneBlk: 0, oppGK: 0, oppV: 0, oppFrac: 0, oppFn: 0, atN: 0, atV: 0, atRd: 0, atT: 0,
  mN: 0, noM: 0, noMrcv: 0, mErr: 0, sErr: 0, mOk: 0, sOk: 0, cutN: 0, cutM: 0, cutS: 0 });
// U24 (1b): the HUD's expected meeting point (actions.thruMeet over the kicked ball), as the aim line draws it
const MBP = makeBallParams(loadData().T), mB = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0 }, mC = createContacts(4);
function meetPoint(T, st, j, R, tx, ty) {
  const b = st.ball; Object.assign(mB, { x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, spin: 0 });
  for (let n = 1; n < 600; n++) { mC.n = 0; stepBallP(mB, MBP, mC); if (thruMeet(T, st, j, MBP.dt * n + 1 / 60, mB.x, mB.y, mB.z, tx, ty, R)) return [mB.x, mB.y]; }
  return null;
}

let dbgN = 0;
function runMatches() {
  const n = +opt('matches', 8), half = +opt('half', 150), seed0 = +opt('seed0', 1);
  const kinds = opt('kinds', 'thru,loft').split(','), rcvMode = opt('rcv', 'neutral'), lane = opt('lane', '1') === '1';
  const F = [0.25, 0.5, 0.75, 1.0];
  const pairs = [['ENG', 'FRA'], ['BRA', 'ARG'], ['GER', 'ITA'], ['ESP', 'NED']];
  const R = {};       // R[kind][f] = { n, rcv, mate, opp, oppEarly, out, offside, foul, other, v0, vz, reach: {...} }
  const RC = {};      // reception analysis for every named-receiver kick: RC['H pass'] = { n, reached, gained, hi, fast, both, zs, vs }
  const goals = [0, 0];
  let lcg = 12345;
  const rnd = () => ((lcg = (lcg * 1103515245 + 12345) >>> 0) / 4294967296);
  for (let m = 0; m < n; m++) {
    const [home, away] = pairs[m % pairs.length];
    const st = createMatch(matchSetup(teams, { seed: seed0 + m, home, away, humans: [{ team: 0 }, null], halfLength: half }));
    st.aux.halfLen = half;
    const sim = createSim(T), base = makeBot(0), inp = createInput();
    let mode = 0, holdN = 0, tgt = -1, kind = '', f = 0, fi = 0, ki = 0, cool = 0, ownT = 0;
    let P = null;        // pending tracked pass of ours
    let K = null;        // reception tracking for the current named-receiver kick
    const FREE = !!T.gameplay.kicks.thruPass.free, FREEL = !!T.gameplay.kicks.loftPass.free, LEAD = +opt('lead', 6), _a = [0, 0];
    const freeK = () => (FREE && kind.startsWith('thru')) || (FREEL && kind === 'loft');   // U24: a free B too
    /** Stick vector: at the mate, or (free through pass) at the spot LEAD m ahead of him toward goal + his run × 0.6 s. */
    const aimAt = (state, p, j) => {
      const q = state.players[j];
      if (!freeK()) { _a[0] = q.x - p.x; _a[1] = q.y - p.y; return _a; }
      const sg = attackGoalY(p.team, state.half) > 1 ? 1 : -1;
      _a[0] = q.x + q.vx * 0.6 - p.x; _a[1] = q.y + q.vy * 0.6 + sg * LEAD - p.y; return _a;
    };
    const bot = (state) => {
      const i = state.ctrlOf[0], b = state.ball;
      if (i < 0) return base(state);
      const p = state.players[i];
      if (mode === 1) {                          // charging: stick at the target (free through pass: at the spot), button held
        const a = aimAt(state, p, tgt);
        inputFromVector(a[0], a[1], false, kind === 'loft', inp, false, kind.startsWith('thru'), kind === 'thruhi');
        if (--holdN <= 0) mode = 2;
        if (b.owner !== i) { mode = 0; return base(state); }
        return inp;
      }
      if (mode === 2) {                          // release tick (U23: SPRINT still held for a lofted through ball)
        const a = aimAt(state, p, tgt);
        inputFromVector(a[0], a[1], false, false, inp, false, false, kind === 'thruhi');
        mode = 3; P = { kind, f, tick: state.tick, kicked: false, by: i };
        return inp;
      }
      if (mode === 3) {                          // the pass travels: receiver stick neutral / steer
        if (!P) { mode = 0; return base(state); }
        if (rcvMode === 'steer' && b.owner < 0) inputFromVector(b.x + b.vx * 0.35 - p.x, b.y + b.vy * 0.35 - p.y, false, false, inp);
        else { inp.mag = 0; inp.fire = inp.fire2 = inp.shoot = inp.thru = inp.sprint = false; }
        return inp;
      }
      if (cool > 0) cool--;
      if (b.owner === i && state.phase === 'play' && !(b.flags & 2)) {
        ownT++;
        const gy = attackGoalY(p.team, st.half);
        const sg = gy > 1 ? 1 : -1, dg = len(CX - p.x, gy - p.y);
        if (dg >= 28 && cool === 0 && ownT > 20 && rnd() < +opt('p', 0.08)) {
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
          if (best >= 0) {
            tgt = best; kind = kinds[ki % kinds.length]; f = F[Math.floor(ki / kinds.length) % F.length]; ki++;
            // U23: a free through pass (kicks.thruPass.free) has no snap: the human aims at a spot lead_m ahead
            // of the runner (+ his run × 0.6 s) and charges the bar for that distance (dist_m over f)
            let fx = f;
            if (freeK()) { const a = aimAt(state, p, tgt), R = kind === 'loft' ? T.gameplay.kicks.loftPass : T.gameplay.kicks.thruPass;
              const pm = R.powerMul ?? 1; fx = Math.max(0, Math.min(1, (len(a[0], a[1]) - R.dist_m[0] * pm) / ((R.dist_m[1] - R.dist_m[0]) * pm))); f = Math.max(0.25, Math.round(fx * 4) / 4); }   // U57: the bar distance × powerMul
            holdN = kind === 'tap' ? 1 : Math.round(fx * (C.barTime_s ?? 0.55) * 60); if (holdN < 1) holdN = 1;
            mode = 1; cool = 60;
            const a = aimAt(state, p, tgt);
            // U24: kind 'tap' = the A button pass (press = instant pass to the mate in the stick's cone)
            inputFromVector(a[0], a[1], kind === 'tap', kind === 'loft', inp, false, kind.startsWith('thru'), kind === 'thruhi');
            return inp;
          }
        }
      } else ownT = 0;
      return base(state);
    };
    const endP = (res) => {
      if (process.env.TRACE && dbgN < +process.env.TRACE) { console.log('END', res, P.f); dbgN++; }
      const r = ((R[P.kind] ||= {})[P.f] ||= bucket());
      if (res === 'opp' && len(st.ball.x - P.bx0, st.ball.y - P.by0) < 10) r.oppNear++;   // U23: cut within 10 m of the kick (the owner: 'it always hits them')
      if (res === 'opp') { const o = st.ball.owner; r.oppGK += o >= 0 && o % 11 === 0 ? 1 : 0; r.oppV += len(st.ball.vx, st.ball.vy);
        const ux = (P.tx >= 0 ? P.tx : P.bx0) - P.bx0, uy = (P.tx >= 0 ? P.ty : P.by0) - P.by0, L = len(ux, uy);
        if (L > 1) { r.oppFrac += ((st.ball.x - P.bx0) * ux + (st.ball.y - P.by0) * uy) / (L * L); r.oppFn++; } }
      if (P.rcvSpot != null) { r.spN++; r.rcvSpot += P.rcvSpot; r.oppSpot += Math.min(P.oppSpot, 40); r.oppLane += Math.min(P.oppLane, 20); if (P.oppSpot < P.rcvSpot) r.oppCloser++; if (P.oppLane < 1.5) r.laneBlk++; }
      if (P.atT) { r.atN++; r.atV += P.atT.v; r.atRd += P.atT.rd; r.atT += P.atT.t; }
      if (P.meetTried && !P.meet) { r.noM++; if (res === 'rcv') r.noMrcv++; }
      if (P.meet) {   // U24 (1b): X (meeting point) vs the bar spot, against where the ball really ended
        const bx = st.ball.x, by = st.ball.y, eM = len(bx - P.meet[0], by - P.meet[1]), eS = len(bx - P.tx, by - P.ty);
        if (res === 'rcv') { r.mN++; r.mErr += eM; r.sErr += eS; if (eM < 3) r.mOk++; if (eS < 3) r.sOk++; }
        else if (res === 'opp') { const lM = len(P.meet[0] - P.bx0, P.meet[1] - P.by0), lS = len(P.tx - P.bx0, P.ty - P.by0), c = len(bx - P.bx0, by - P.by0);
          r.cutN++; r.cutM += lM > 1 ? Math.min(c / lM, 2) : 1; r.cutS += lS > 1 ? Math.min(c / lS, 2) : 1; }
      }
      r.n++; r[res]++; r.v0 += P.v0; r.vz += P.vz; r.dist += P.dist;
      if (P.reach) { r.reached++; if (P.reach.g) r.gainedAtReach++; if (P.reach.hi && P.reach.fast) r.both++; else if (P.reach.hi) r.hi++; else if (P.reach.fast) r.fast++; }
      r.minD += Math.min(P.minD, 10);
      if (res === 'opp' && !P.reach) r.oppEarly++;
      if (P.flightT != null) r.flight += P.flightT;
      P = null; mode = 0; cool = 30;
    };
    const endK = (gainer) => {
      if (!K) return;
      const key = `${K.team === 0 ? 'H' : 'C'} ${K.type}`;
      const r = (RC[key] ||= { zb: [0, 0, 0, 0], n: 0, reached: 0, gained: 0, rcvGained: 0, hi: 0, fast: 0, both: 0, z: 0, v: 0, thr: 0 });
      r.n++; if (gainer === K.rcv) r.rcvGained++;
      if (K.reach) {
        r.reached++; if (K.reach.g) r.gained++;
        r.z += K.reach.z; r.v += K.reach.v; r.thr += K.reach.thr;
        const zb = K.reach.z <= 0.5 ? 0 : K.reach.z <= 0.85 ? 1 : K.reach.z <= 1.4 ? 2 : 3; r.zb[zb]++;
        if (!K.reach.g) { if (K.reach.hi && K.reach.fast) r.both++; else if (K.reach.hi) r.hi++; else if (K.reach.fast) r.fast++; }
      }
      K = null;
    };
    for (let t = 0; t < 400000 && st.phase !== 'end'; t++) {
      for (const X of [K, P && P.kicked ? P : null]) {
        if (!X || X.reach || X.rcv == null || X.rcv < 0) continue;
        const q = st.players[X.rcv], b0 = st.ball;
        X.pre = { z: b0.z, v: len(b0.vx - q.vx, b0.vy - q.vy), thr: trapThr(st, X.rcv) };
      }
      const ev = sim.step(st, [bot(st), null]);
      if (process.env.TRACE && P && P.kicked && P.rcv >= 0 && (st.tick - P.t0) % 4 === 0 && dbgN < +process.env.TRACE) {
        const q = st.players[P.rcv], c = st.ctl[0];
        console.log(`t${st.tick - P.t0} rcv ${q.x.toFixed(1)},${q.y.toFixed(1)} v ${q.vx.toFixed(1)},${q.vy.toFixed(1)} ctrl ${q.ctrl} act ${q.act} | ball ${st.ball.x.toFixed(1)},${st.ball.y.toFixed(1)} v ${st.ball.vx.toFixed(1)},${st.ball.vy.toFixed(1)} own ${st.ball.owner} | spot ${c.tx.toFixed(1)},${c.ty.toFixed(1)} passTo ${st.aux.passTo} lockK ${c.lockK}`);
      }
      const b = st.ball;
      let stop = '';
      for (const e of ev) {
        if (e.kind === 'goal') goals[e.team ?? 0]++;
        if (e.kind === 'kick') {
          endK(-1);
          if (st.aux.passTo >= 0 && e.type !== 'shot') K = { team: e.team, type: e.type, rcv: st.aux.passTo, reach: null };
          if (P && !P.kicked && e.by === P.by) {
            P.kicked = true; P.rcv = st.aux.passTo; P.v0 = len(b.vx, b.vy); P.vz = b.vz; P.minD = 1e9; P.t0 = st.tick;
            const c = st.ctl[0]; P.tx = c.tx; P.ty = c.ty; P.bx0 = b.x; P.by0 = b.y; P.atT = null;
            if (P.rcv >= 0 && P.tx >= 0) {
              const q = st.players[P.rcv]; P.rcvSpot = len(q.x - P.tx, q.y - P.ty); P.oppSpot = 1e9; P.oppLane = 1e9;
              const ex = P.tx - b.x, ey = P.ty - b.y, el2 = ex * ex + ey * ey;
              for (let o = 11; o < 22; o++) { const r = st.players[o]; if (r.sentOff) continue;
                P.oppSpot = Math.min(P.oppSpot, len(r.x - P.tx, r.y - P.ty));
                const u = Math.max(0, Math.min(1, ((r.x - b.x) * ex + (r.y - b.y) * ey) / el2)); P.oppLane = Math.min(P.oppLane, len(r.x - b.x - u * ex, r.y - b.y - u * ey)); }
            }
            P.dist = P.rcv >= 0 ? len(st.players[P.rcv].x - b.x, st.players[P.rcv].y - b.y) : 0;
            P.meetTried = P.rcv >= 0 && freeK();
            P.meet = P.rcv >= 0 && freeK() ? meetPoint(T, st, P.rcv, P.kind === 'loft' ? T.gameplay.kicks.loftPass : T.gameplay.kicks.thruPass, P.tx, P.ty) : null;
          } else if (P && P.kicked) { stop = e.by === P.rcv ? 'other' : e.team === 0 ? 'mate' : 'opp'; P.touchType = e.type; }   // somebody else kicked / headed it first
        }
        if (e.kind === 'out' && P && P.kicked) stop = 'out';
        if (e.kind === 'offside' && P && P.kicked) stop = 'offside';
        if (e.kind === 'foul' && P && P.kicked) stop = 'foul';
      }
      // reception: the first tick the named receiver has the loose ball within trap reach (≤ trapRcvDist):
      // owner = him after the step → taken at first reach (values from before the step); still loose
      // within reach → not taken (too high / too fast for his threshold)
      for (const X of [K, P && P.kicked ? P : null]) {
        if (!X || X.reach || X.rcv == null || X.rcv < 0 || !X.pre) continue;
        const q = st.players[X.rcv];
        if (b.owner === X.rcv) { X.reach = { ...X.pre, hi: false, fast: false, g: true }; if (X === P) X.flightT = (st.tick - X.t0) / 60; continue; }
        if (b.owner >= 0 || st.phase !== 'play') continue;
        const dd = len(b.x - q.x, b.y - q.y);
        if (X === P) X.minD = Math.min(X.minD, dd);
        if (dd <= (D.trapRcvDist_m ?? 1.35) && b.z <= 2.2) {
          const v = len(b.vx - q.vx, b.vy - q.vy), thr = trapThr(st, X.rcv);
          X.reach = { z: b.z, v, thr, hi: b.z > (D.trapMateMaxZ_m ?? 0.85), fast: v > thr, g: false };
          if (X === P) X.flightT = (st.tick - X.t0) / 60;
        }
      }
      if (b.owner >= 0 && K) endK(b.owner);
      if (P && P.kicked && P.kind.startsWith('thru') && P.tx >= 0 && P.rcv >= 0 && !P.atT && b.owner < 0) {
        const ux = P.tx - P.bx0, uy = P.ty - P.by0, L = len(ux, uy) || 1;
        if (((b.x - P.bx0) * ux + (b.y - P.by0) * uy) / L >= L) {
          const q = st.players[P.rcv];
          P.atT = { v: len(b.vx, b.vy), rd: len(q.x - P.tx, q.y - P.ty), t: (st.tick - P.t0) / 60 };
        }
      }
      if (P && P.kicked) {
        if (b.owner >= 0) {
          const o = b.owner;
          endP(o === P.rcv ? 'rcv' : st.players[o].team === 0 ? 'mate' : 'opp');
        } else if (stop) endP(stop);
        else if (st.phase !== 'play') endP('other');
        else if (st.tick - P.t0 > 600) endP('other');
      } else if (P && !P.kicked && st.tick - P.tick > 30) { P = null; mode = 0; }
      if (st.phase !== 'play' && K) endK(-2);
    }
  }
  const pc = (a, b) => (b ? `${(100 * a / b).toFixed(0)}%` : '-');
  console.log(`MATCH ${n} × half ${half}s, receiver ${rcvMode}, open lane ${lane}; goals H ${goals[0]} C ${goals[1]}`);
  for (const k of Object.keys(R)) {
    console.log(`\n${k.toUpperCase()}  (f: n | target | other mate | opp (before reach) | out | offside | foul | other || v0 vz dist flight | reached: took / too high / too fast / both | min dist)`);
    let tot = bucket();
    for (const fk of Object.keys(R[k]).sort()) {
      const r = R[k][fk];
      for (const x of Object.keys(tot)) tot[x] += r[x];
      line(fk, r);
    }
    line('all', tot);
  }
  function line(fk, r) {
    console.log(` f ${String(fk).padEnd(4)} n ${String(r.n).padStart(3)} | rcv ${pc(r.rcv, r.n).padStart(4)} | mate ${pc(r.mate, r.n).padStart(4)} | opp ${pc(r.opp, r.n).padStart(4)} (${pc(r.oppEarly, r.n)}, <10m ${pc(r.oppNear, r.n)}) | out ${pc(r.out, r.n).padStart(4)} | offs ${pc(r.offside, r.n).padStart(4)} | foul ${pc(r.foul, r.n)} | oth ${pc(r.other, r.n)} || v0 ${(r.v0 / r.n).toFixed(1)} vz ${(r.vz / r.n).toFixed(1)} d ${(r.dist / r.n).toFixed(1)} fl ${(r.flight / Math.max(1, r.reached)).toFixed(2)}s | reached ${r.reached}: took ${pc(r.gainedAtReach, r.reached)} hi ${pc(r.hi, r.reached)} fast ${pc(r.fast, r.reached)} both ${pc(r.both, r.reached)} | minD ${(r.minD / r.n).toFixed(1)}`);
    if (r.oppFn || r.atN) console.log(`        opp: GK ${pc(r.oppGK, r.opp)}, ball ${(r.oppV / Math.max(1, r.opp)).toFixed(1)} m/s at the cut, at ${(100 * r.oppFrac / Math.max(1, r.oppFn)).toFixed(0)}% of the way to the spot | ball at the spot: n ${r.atN}, ${(r.atV / Math.max(1, r.atN)).toFixed(1)} m/s after ${(r.atT / Math.max(1, r.atN)).toFixed(2)} s, receiver ${(r.atRd / Math.max(1, r.atN)).toFixed(1)} m from it`);
    if (r.mN || r.cutN || r.noM) console.log(`        line (U24 1b): received n ${r.mN}: X ${(r.mErr / Math.max(1, r.mN)).toFixed(1)} m off (within 3 m ${pc(r.mOk, r.mN)}) vs bar spot ${(r.sErr / Math.max(1, r.mN)).toFixed(1)} m (${pc(r.sOk, r.mN)}) | no meet predicted ${r.noM} (received anyway ${r.noMrcv}) | cut n ${r.cutN} at ${(100 * r.cutM / Math.max(1, r.cutN)).toFixed(0)}% of the line to the X (${(100 * r.cutS / Math.max(1, r.cutN)).toFixed(0)}% to the spot)`);
    if (r.spN) console.log(`        at the kick: receiver ${(r.rcvSpot / r.spN).toFixed(1)} m from the spot, nearest opponent ${(r.oppSpot / r.spN).toFixed(1)} m (closer than him ${pc(r.oppCloser, r.spN)}), opponent within 1.5 m of the ball's line ${pc(r.laneBlk, r.spN)} (mean ${(r.oppLane / r.spN).toFixed(1)} m)`);
  }
  console.log('\nRECEPTION of every named-receiver kick (team type: n | reached | took at first reach | not taken: too high / too fast / both | mean z v thr at reach | receiver got it in the end)');
  for (const k of Object.keys(RC).sort()) {
    const r = RC[k], rr = r.reached || 1, miss = r.reached - r.gained;
    console.log(` ${k.padEnd(12)} n ${String(r.n).padStart(4)} | reached ${pc(r.reached, r.n).padStart(4)} | took ${pc(r.gained, r.reached).padStart(4)} | miss ${miss}: hi ${pc(r.hi, miss)} fast ${pc(r.fast, miss)} both ${pc(r.both, miss)} | z ${(r.z / rr).toFixed(2)} v ${(r.v / rr).toFixed(1)} thr ${(r.thr / rr).toFixed(1)} | rcv got ${pc(r.rcvGained, r.n)} | z at reach ≤.5 ${pc(r.zb[0], r.reached)} .5-.85 ${pc(r.zb[1], r.reached)} .85-1.4 ${pc(r.zb[2], r.reached)} >1.4 ${pc(r.zb[3], r.reached)}`);
  }
  out.match = { R, RC, goals };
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
      const SBT = C.shotBarTime_s || C.barTime_s || 0.55, hold = Math.max(1, Math.round(f * SBT * 60));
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
    console.log(` f ${f.toFixed(2)} hold ${(f * (C.shotBarTime_s || C.barTime_s || 0.55)).toFixed(2)}s | on ${(100 * row.on / row.n).toFixed(0)}% goal ${(100 * row.goal / row.n).toFixed(0)}% over ${(100 * row.over / row.n).toFixed(0)}% wide ${(100 * row.wide / row.n).toFixed(0)}% | vz ${(row.vz / row.n).toFixed(1)} vxy ${(row.v / row.n).toFixed(1)}`);
  }
  out.shots = res;
}

if (!argv.includes('--shots-only')) runMatches();
if (argv.includes('--shots') || argv.includes('--shots-only')) runShots();
if (opt('json')) fs.writeFileSync(opt('json'), JSON.stringify(out, null, 1));
