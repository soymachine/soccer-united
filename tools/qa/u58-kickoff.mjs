#!/usr/bin/env node
// u58-kickoff.mjs — U58 (owner: "the CPU always gives the ball to my team at its kick-off"). Headless AI-vs-AI:
// at every kick-off (start, after a goal, second half) it records who takes it, the receiver the kick picked
// (aux.passTo) and the team of the first player to own the ball afterwards (within 6 s).
//   node tools/qa/u58-kickoff.mjs [--matches 20] [--set path=value ...]
import { loadData, matchSetup } from '../../tests/helpers/sim-harness.mjs';
import { createMatch } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const { T, teams } = loadData();
argv.forEach((a, i) => { if (a !== '--set') return; const [p, v] = argv[i + 1].split('='); const ks = p.split('.'); let o = T; for (let k = 0; k < ks.length - 1; k++) o = o[ks[k]] ??= {}; let val; try { val = JSON.parse(v); } catch { val = v; } o[ks.at(-1)] = val; });
const N = Number(opt('matches', 20));
const pairs = [['BRA', 'ARG'], ['ENG', 'FRA'], ['GER', 'ITA'], ['ESP', 'NED']];
const acc = { n: 0, own: 0, opp: 0, none: 0, toMate: 0 };
for (let m = 0; m < N; m++) {
  const [h, a] = pairs[m % pairs.length];
  const st = createMatch(matchSetup(teams, { seed: 300 + m, home: h, away: a, humans: argv.includes('--human') ? [{ team: 0 }, null] : [null, null] })), sim = createSim(T);
  let prev = '', team = -1, watch = -1, picked = 0;
  for (let t = 0; t < 2 * 150 * 60 + 600 && st.phase !== 'end'; t++) {
    if (st.phase === 'kickoff' && st.restart) team = st.restart.team;
    sim.step(st, [null, null]);
    if (prev === 'kickoff' && st.phase === 'play') { if (argv.includes('--trace') && team === 1) { const p = st.players[st.restart?.takerId ?? 0]; console.log('t', st.tick, 'passTo', st.aux.passTo, 'ball', st.ball.vx.toFixed(1), st.ball.vy.toFixed(1)); } watch = 360; picked = st.aux.passTo >= 0 && st.players[st.aux.passTo].team === team ? 1 : 0; }
    prev = st.phase;
    if (watch > 0 && (!argv.includes('--human') || team === 1)) {
      const o = st.ball.owner, k = st.restart?.takerId;
      if (o >= 0 && st.players[o].team !== team) { acc.opp++; acc.n++; acc.toMate += picked; watch = -1; }
      else if (o >= 0 && st.aux.kickT > 0.3 && o !== st.aux.kickId) { acc.own++; acc.n++; acc.toMate += picked; watch = -1; }
      else if (--watch === 0 || st.phase !== 'play') { acc.none++; acc.n++; acc.toMate += picked; watch = -1; }
    }
  }
}
console.log(`kick-offs ${acc.n} (${N} matches) | first owner: kicking team ${acc.own}, opponents ${acc.opp}, nobody/dead ${acc.none} | kick aimed at a mate ${acc.toMate}`);
