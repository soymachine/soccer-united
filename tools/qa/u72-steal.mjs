#!/usr/bin/env node
// u72-steal.mjs — U72: % of standing steals (SHOOT near a carrier) won / fouls / missed, by where the defender comes from, the carrier's
// speed and tackling against dribbling.   node tools/qa/u72-steal.mjs [--n 60]
import { loadData, matchSetup } from '../../tests/helpers/sim-harness.mjs';
import { createMatch, createInput } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
const i0 = process.argv.indexOf('--n'), N = i0 > 0 ? +process.argv[i0 + 1] : 60, { T, teams } = loadData();
for (const [tk, dr] of [[8, 4], [6, 6], [4, 8]]) for (const [name, rel] of [['front', 0], ['side', 90], ['behind', 180]]) {
  let line = `tackling ${tk} dribbling ${dr} ${name.padEnd(6)}`;
  for (const run of [0, 6]) {
    let won = 0, foul = 0;
    for (let k = 0; k < N; k++) {
      const st = createMatch(matchSetup(teams, { seed: 100 + k, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })), sim = createSim(T);
      for (let t = 0; t < 2000 && st.phase !== 'play'; t++) sim.step(st, [null, null]);
      st.players.forEach((p, i) => { if (i % 11 && i !== 9 && i !== 18) { p.x = 2 + (i % 11) * 2; p.y = i < 11 ? 5 : 103; } p.vx = p.vy = 0; });
      if (st.ctrlOf[0] >= 0) st.players[st.ctrlOf[0]].ctrl = -1; st.ctrlOf[0] = 9;
      const D = st.players[9], C = st.players[18], b = st.ball, f = Math.PI / 2 + 0.6 * ((k % 5) - 2) / 2;   // up his attacking way
      D.ctrl = 0; D.attr.tackling = tk; C.attr.dribbling = dr; C.x = 40; C.y = 45; C.face = f; C.vx = Math.cos(f) * run; C.vy = Math.sin(f) * run; C.act = 'dribble';
      Object.assign(b, { x: 40 + Math.cos(f) * 0.7, y: 45 + Math.sin(f) * 0.7, z: 0, vx: C.vx, vy: C.vy, vz: 0, owner: 18, lastTouch: 18, lastTeam: 1, flags: 0 });
      const a = f + rel * Math.PI / 180, R = rel === 180 ? 1.1 : 1.9; D.x = 40 + Math.cos(a) * R; D.y = 45 + Math.sin(a) * R; D.act = 'run'; D.vx = rel ? C.vx : 0; D.vy = rel ? C.vy : 0;
      for (let t = 0; t < 27; t++) { const inp = createInput(); inp.shoot = !t; const ev = sim.step(st, [inp, null]); if (ev.some((e) => e.kind === 'tackle' && e.by === 9 && e.won)) { won++; break; } if (ev.some((e) => e.kind === 'foul')) { foul++; break; } }
    }
    line += ` | ${run ? 'running' : 'stood  '} won ${String(Math.round(100 * won / N)).padStart(3)} % foul ${String(Math.round(100 * foul / N)).padStart(2)} %`;
  }
  console.log(line);
}
