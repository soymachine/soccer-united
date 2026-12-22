#!/usr/bin/env node
// u67-setplays.mjs — what the drawings are worth (docs/design/tactics-zones.md, U67).
//   node tools/qa/u67-setplays.mjs plan [--matches 16] [--seed0 1]   CPU with its own drawings (team 0) v without any
//   node tools/qa/u67-setplays.mjs corner|freekick --mine <i|-1> --theirs <i|-1> [--matches 16]   restarts staged in a row:
//        goals and shots of the taking side within 8 s, and those of the other side within 15 s
import { loadAll, runFunMatch, pairFor } from './fun.mjs';
import { emptyZones } from '../../src/game/zones.js';
import { applySet } from '../../src/game/setplays.js';
import { matchSetup } from '../../src/game/teams.js';
import { createMatch } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
import { award } from '../../src/game/rules.js';
import { attackGoalY, attackSign } from '../../src/game/common.js';
import { CX, WIDTH } from '../../src/game/pitch.js';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const { T, teams } = loadAll(), kase = process.argv[2] || 'plan', N = +arg('matches', 16), seed0 = +arg('seed0', 1);
if (kase === 'plan') {
  const s = [0, 0, 0, 0, 0]; let w = 0, l = 0;
  for (let m = 0; m < N; m++) {
    const [home, away] = pairFor(teams, m), side = m & 1;
    // the same match with the plan on one side only: matchSetup draws both, the other side's drawing is taken away
    const r = runFunMatch(T, teams, { seed: seed0 + m, home, away, halfLength_s: 90, tactics: 'auto', difficulty: arg('diff', 'normal'), onSetup: (st) => { st.zones[1 - side].fill(0); } });
    const a = r.score[side], b = r.score[1 - side];
    s[0] += a; s[1] += b; s[2] += r.shots[side]; s[3] += r.shots[1 - side]; s[4] += r.possT[side] / (r.possT[0] + r.possT[1]); if (a > b) w++; if (a < b) l++;
  }
  console.log(JSON.stringify({ N, gf: s[0], ga: s[1], sf: s[2], sa: s[3], pos: +(s[4] / N).toFixed(3), w, l }));
} else {
  const mine = +arg('mine', -1), theirs = +arg('theirs', -1), per = +arg('per', 12), o = { n: 0, g: 0, s: 0, cg: 0, cs: 0 };
  for (let m = 0; m < N; m++) {
    const [home, away] = pairFor(teams, m);
    const setup = matchSetup(teams, { seed: seed0 + m, home, away, halfLength_s: 300, humans: [null, null], T, auto: [true, true], cpuPlan: false });
    const st = createMatch(setup), sim = createSim(T), inp = [null, null], t = m & 1, byName = [0, 1].map((k) => (i, a) => st.players[k * 11 + i].attr[a] ?? 5);
    const k0 = kase === 'corner' ? 0 : 2, zs = [emptyZones(), emptyZones()];
    if (mine >= 0) applySet(zs[t], k0, mine, byName[t]);
    if (theirs >= 0) applySet(zs[1 - t], k0 + 1, theirs, byName[1 - t]);
    for (const k of [0, 1]) for (let i = 0; i < zs[k].length; i++) st.zones[k][i] = zs[k][i];
    for (let i = 0; i < 600; i++) sim.step(st, inp);
    for (let q = 0; q < per; q++) {
      while (st.phase !== 'play') sim.step(st, inp);
      const gy = attackGoalY(t, st.half), sg = attackSign(t, st.half), right = q & 1 ? 1 : -1;
      for (const p of st.players) if (p.id % 11 && !p.sentOff) { p.y = gy - sg * (8 + (p.id * 7 + q * 5) % 38); p.x = 12 + (p.id * 13 + q * 11) % 78; }   // the play was at that end
      if (kase === 'corner') award(sim.ctx ?? sim, st, 'corner', t, right > 0 ? WIDTH - 0.3 : 0.3, gy - sg * 0.3); else award(sim.ctx ?? sim, st, 'freekick', t, CX + right * 14, gy - sg * 26);
      while (st.phase !== 'play') sim.step(st, inp);
      const s0 = st.score.slice(); let shot = [0, 0], tk = 0;
      while (tk < 900 && st.score[0] === s0[0] && st.score[1] === s0[1]) { const ev = sim.step(st, inp); tk++; for (const e of ev || []) if (e.type === 'shot') { const tm = e.team ?? (e.player < 11 ? 0 : 1); if (tm !== t || tk < 480) shot[tm]++; } }
      o.n++; if (st.score[t] > s0[t] && tk < 480) o.g++; if (st.score[1 - t] > s0[1 - t]) o.cg++;
      if (shot[t]) o.s++; if (shot[1 - t]) o.cs++;
    }
  }
  console.log(`${kase} mine ${mine} theirs ${theirs}: ${o.n} kicks, goals ${(100 * o.g / o.n).toFixed(1)} %, shot ${(100 * o.s / o.n).toFixed(0)} %, against: goals ${(100 * o.cg / o.n).toFixed(1)} %, shot ${(100 * o.cs / o.n).toFixed(0)} %`);
}
