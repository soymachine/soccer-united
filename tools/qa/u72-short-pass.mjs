#!/usr/bin/env node
// u72-short-pass.mjs — U72 (owner: "a normal pass to a mate up the pitch sometimes does not even get half way"): what
// happens to every human A pass (FIRE tap) in matches of the scripted human vs the CPU.
//   node tools/qa/u72-short-pass.mjs [--matches 6] [--half 150] [--seed0 1] [--surface normal|wet|muddy|hard|snow] [--set path=v ...] [--list]
// Per pass: the first thing that ends it, and how far along the way to its target (0..1) the ball was then:
//   rcv / mate = taken by the target / another mate · opp = taken by an opponent · hitKicker / hitMate / hitOpp = it bounced
//   off a body first (then who got it) · dead = it slowed under 3 m/s with nobody on it.
import { loadData, matchSetup, makeBot } from '../../tests/helpers/sim-harness.mjs';
import { createMatch } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
import { SURFACES } from '../../src/game/conditions.js';
import { inputFromVector } from '../../src/game/state.js';
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const { T, teams } = loadData();
argv.forEach((a, i) => { if (a !== '--set') return; const [p, v] = argv[i + 1].split('='), ks = p.split('.'); let o = T; for (const k of ks.slice(0, -1)) o = o[k]; o[ks.at(-1)] = JSON.parse(v); });
const N = +opt('matches', 6), half = +opt('half', 150), S0 = +opt('seed0', 1), surface = opt('surface', 'normal'), pairs = [['ENG', 'FRA'], ['BRA', 'ARG'], ['GER', 'ITA'], ['ESP', 'NED']];
const R = {}; let n = 0, short = 0; const shortBy = {};
for (let m = 0; m < N; m++) {
  const st = createMatch(matchSetup(teams, { seed: S0 + m, home: pairs[m % 4][0], away: pairs[m % 4][1], humans: [{ team: 0 }, null], halfLength: half }));
  st.aux.surf = SURFACES.indexOf(surface); st.aux.halfLen = half;
  const sim = createSim(T), base = makeBot(0); let P = null, cool = 0, cnt = 0;
  const bot = (s) => { const i = s.ctrlOf[0], inp = base(s); if (cool > 0) cool--;   // more passes than the base bot: whenever he has carried it for 0.4 s, at a mate 8-30 m off
    if (i >= 0 && s.phase === 'play' && s.ball.owner === i && !(s.ball.flags & 2) && !inp.shoot) { if (++cnt > 24 && !cool) { const p = s.players[i]; let b = -1, bs = 1e9;
      for (let j = 1; j < 11; j++) { const q = s.players[j], d = Math.hypot(q.x - p.x, q.y - p.y); if (j === i || q.sentOff || d < 8 || d > 30) continue; const sc = ((j * 7 + s.tick) % 11) - Math.abs(q.y - p.y) / d * 6; if (sc < bs) { bs = sc; b = j; } }
      if (b >= 0) { const q = s.players[b], d = Math.hypot(q.x - p.x, q.y - p.y); inputFromVector(q.x - p.x, q.y - p.y, true, false, inp); cool = 40; cnt = 0; } } } else cnt = 0;
    return inp; };
  for (let t = 0; t < 200000 && st.phase !== 'end'; t++) {
    const i0 = st.ctrlOf[0], own0 = st.ball.owner, ev = sim.step(st, [bot(st), null]), b = st.ball;
    if (P) {
      const u = ((b.x - P.x) * P.ux + (b.y - P.y) * P.uy) / P.d, f = Math.max(0, Math.min(1.5, u)), hit = b.lastTouch !== P.by && b.owner < 0 ? b.lastTouch : -1;
      let end = '';
      if (!P.hit && b.owner < 0 && (hit >= 0 || (st.tick - P.t > 6 && (b.vx * P.ux + b.vy * P.uy) < 0.3 * P.v))) { P.hit = hit < 0 ? 'hitKicker' : hit === P.to ? 'hitRcv' : st.players[hit].team === 0 ? 'hitMate' : 'hitOpp'; P.hf = f; }
      if (b.owner >= 0) end = b.owner === P.to ? 'rcv' : b.owner === P.by ? 'kicker' : st.players[b.owner].team === 0 ? 'mate' : 'opp';
      else if (st.phase !== 'play') end = 'out'; else if (Math.hypot(b.vx, b.vy) < 3) end = 'dead';
      if (end) { const k = (P.hit ? P.hit + '>' : '') + end, r = R[k] ||= { n: 0, f: 0, half: 0 }, ff = P.hit ? P.hf : f; n++; r.n++; r.f += ff; if (ff < 0.55) { r.half++; if (end !== 'rcv') { short++; shortBy[k] = (shortBy[k] || 0) + 1; } }
        if (argv.includes('--list') && ff < 0.55 && end !== 'rcv') console.log(m, st.tick, k, `d ${P.d.toFixed(1)} v ${P.v.toFixed(1)} f ${ff.toFixed(2)} lane ${P.lane.toFixed(1)} to ${P.to} run ${P.run.toFixed(1)}`); P = null; }
    }
    for (const e of ev) if (e.kind === 'kick' && e.type === 'pass' && e.team === 0 && e.by === i0 && own0 === i0) {
      const to = st.aux.passTo, q = to >= 0 ? st.players[to] : null, v = Math.hypot(b.vx, b.vy), dx = q ? q.x - b.x : b.vx / v * 15, dy = q ? q.y - b.y : b.vy / v * 15, d = Math.hypot(dx, dy), p = st.players[i0]; let lane = 99;
      for (let j = 11; j < 22; j++) { const o = st.players[j], a = (o.x - b.x) * dx / d + (o.y - b.y) * dy / d; if (a > 0 && a < d) lane = Math.min(lane, Math.abs((o.x - b.x) * dy / d - (o.y - b.y) * dx / d)); }
      P = { by: i0, to, x: b.x, y: b.y, ux: dx / d, uy: dy / d, d, v, t: st.tick, lane, run: Math.hypot(p.vx, p.vy) };
    }
  }
}
console.log(`${surface} n ${n}, stopped before 55 % of the way (not received): ${short} (${(100 * short / n).toFixed(1)} %)`, shortBy);
for (const [k, r] of Object.entries(R).sort((a, b) => b[1].n - a[1].n)) console.log(k.padEnd(18), `${(100 * r.n / n).toFixed(1)} %`.padStart(7), `at ${(r.f / r.n).toFixed(2)} of the way, < 0.55: ${r.half}`);
