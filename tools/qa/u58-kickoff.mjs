#!/usr/bin/env node
// u58-kickoff.mjs — U58 (owner: "the CPU always gives the ball to my team when it kicks off from the centre").
// Headless (Node, the real sim), human on team 0. Per match, three times: 15 s of play, then a kick-off awarded to
// the CPU team (rules.beginKickoff). It records the kick (did the CPU aim at a mate: aux.passTo of its team), the
// owners in the 5 s after it, and whether team 0 won the ball — and whether the human-controlled player did.
//   node tools/qa/u58-kickoff.mjs [--matches 16] [--chase] [--set path=value ...]
// --chase: the human holds the stick toward the ball with SPRINT (a player pressing the kick-off); else idle.
import { loadData, matchSetup } from '../../tests/helpers/sim-harness.mjs';
import { createMatch } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
import { beginKickoff } from '../../src/game/rules.js';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const { T, teams } = loadData();
argv.forEach((a, i) => { if (a !== '--set') return; const [p, v] = argv[i + 1].split('='); const ks = p.split('.'); let o = T; for (let k = 0; k < ks.length - 1; k++) o = o[ks[k]] ??= {}; let val; try { val = JSON.parse(v); } catch { val = v; } o[ks.at(-1)] = val; });
const N = Number(opt('matches', 16)), CHASE = argv.includes('--chase');
const chaser = (st) => {
  if (!CHASE) return null;
  const p = st.players[st.ctrlOf[0]], b = st.ball, a = Math.atan2(b.y - p.y, b.x - p.x);
  return { ang: ((Math.round(a / (2 * Math.PI) * 256) % 256) + 256) % 256, mag: 15, sprint: true };
};
const pairs = [['BRA', 'ARG'], ['ENG', 'FRA'], ['GER', 'ITA'], ['ESP', 'NED']];
const acc = { n: 0, toMate: 0, firstOpp: 0, lost: 0, byHuman: 0 };
for (let m = 0; m < N; m++) {
  const [h, a] = pairs[m % pairs.length];
  const st = createMatch(matchSetup(teams, { seed: 500 + m, home: h, away: a, humans: [{ team: 0 }, null] })), sim = createSim(T);
  for (let k = 0; k < 3; k++) {
    for (let t = 0; t < 900; t++) sim.step(st, [chaser(st), null]);
    for (let g = 0; g < 900 && st.phase !== 'play'; g++) sim.step(st, [chaser(st), null]);
    if (!sim.events) sim.events = [];
    st.ball.owner = -1; beginKickoff(sim, st, 1);
    const seq = []; let w = 300, started = false, prev = st.phase;
    for (let g = 0; g < 1200 && w > 0; g++) {
      sim.step(st, [chaser(st), null]);
      if (prev === 'kickoff' && st.phase === 'play') { const j = st.aux.passTo; if (j >= 11) acc.toMate++; }
      prev = st.phase;
      if (st.phase === 'play') { started = true; const o = st.ball.owner; if (o >= 0 && seq.at(-1) !== o) seq.push(o); w--; } else if (started) break;
    }
    acc.n++;
    if (seq.length > 1 && seq[1] < 11) acc.firstOpp++;
    const lo = seq.find((o) => o < 11);
    if (lo !== undefined) { acc.lost++; if (lo === st.ctrlOf[0]) acc.byHuman++; }
  }
}
console.log(`CPU kick-offs ${acc.n} (${N} matches${CHASE ? ', human presses' : ', human idle'}) | aimed at a mate ${acc.toMate} | first receiver an opponent ${acc.firstOpp} | lost within 5 s ${acc.lost} (won by the human-controlled player ${acc.byHuman})`);
