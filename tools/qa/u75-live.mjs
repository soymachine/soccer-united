#!/usr/bin/env node
// u75-live.mjs — CPU matches counting the U75 "live match" events per match: advantages (kept / recalled), goals in
// added time, added minutes, injuries by cause. node tools/qa/u75-live.mjs [--matches 12] [--seed0 1] [--pitch huge] [--sim]
import { loadAll, pairFor } from './fun.mjs';
import { matchSetup } from '../../src/game/teams.js';
import { pitchPreset } from '../../src/game/pitch.js';
import { createMatch, createInput } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
import { addedMinute } from '../../src/game/live.js';
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const N = +arg('matches', 12), S0 = +arg('seed0', 1), sim = process.argv.includes('--sim');
const G = loadAll();
const scale = pitchPreset(arg('pitch', 'huge')).scale;
const c = { matches: 0, goals: 0, fouls: 0, adv: 0, recalled: 0, advGoal: 0, added: 0, halves: 0, late: 0, foulInj: 0, muscle: 0, cards: 0, ticks: 0 };
for (let i = 0; i < N; i++) {
  const [home, away] = pairFor(G.teams, i);
  const st = createMatch(matchSetup(G.teams, { seed: S0 + i, home, away, halfLength_s: 150, humans: [null, null], pitchScale: scale, T: G.T, auto: [true, true], offside: true, sim })), S = createSim(G.T), inp = [createInput(), createInput()];
  let adv = 0;
  while (st.phase !== 'end' && st.tick < 200000) {
    const was = st.aux.advBy && st.aux.advT >= 0;
    const ev = S.step(st, inp);
    for (const e of ev) {
      if (e.kind === 'advantage') { c.adv++; adv = st.tick; }
      if (e.kind === 'foul') c.fouls++;
      if (e.kind === 'card') c.cards++;
      if (e.kind === 'whistle' && e.why === 'foul' && was) c.recalled++;
      if (e.kind === 'goal') { c.goals++; if (addedMinute(st, G.T)) c.late++; if (st.tick - adv < 900 && adv) c.advGoal++; }
      if (e.kind === 'added') { c.added += e.min; c.halves++; }
      if (e.kind === 'injury') c[e.why === 'foul' ? 'foulInj' : 'muscle']++;
    }
  }
  c.matches++; c.ticks += st.tick;
}
const p = (x) => +(x / c.matches).toFixed(2);
console.log(JSON.stringify({ ...Object.fromEntries(Object.entries(c).map(([k, v]) => [k, k === 'matches' ? v : p(v)])), addedPerHalf: +(c.added / c.halves).toFixed(2) }));
