#!/usr/bin/env node
// u72-headers.mjs — U72 (owner: "it is very hard to hit the ball with the head"): a human under a lofted ball, SHOOT pressed once,
// `early` s before the ball comes down to 1.9 m, ± 0.07 s, from 0-4 m off the spot. Every trial: another flight
// (0.9-1.7 s, 7-19 m/s, 1.5-2.3 m high at the spot, any side), half of them a pass to him, half a loose ball. % of the balls he meets with the head / a volley.
//   node tools/qa/u72-headers.mjs [--n 60]
import { loadData, matchSetup } from '../../tests/helpers/sim-harness.mjs';
import { createMatch, createInput, inputFromVector } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
const i0 = process.argv.indexOf('--n'), N = i0 > 0 ? +process.argv[i0 + 1] : 60, { T, teams } = loadData();
let all = 0, tot = 0;
for (const steer of [0, 1]) for (const off of [0.3, 1.5, 3]) {
  let line = `${steer ? 'steers to the spot' : 'stick neutral     '} ${off} m off |`;
  for (const early of [0.9, 0.6, 0.35, 0.15, 0.05, 0]) {
    let ok = 0;
    for (let k = 0; k < N; k++) {
      const st = createMatch(matchSetup(teams, { seed: 100 + k, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })), sim = createSim(T);
      for (let t = 0; t < 2000 && st.phase !== 'play'; t++) sim.step(st, [null, null]);
      const D = st.players[9], b = st.ball, sx = 40, sy = 40, a = k * 2.4, R = (n) => { const x = Math.sin((k + 1) * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); }, up = 6.283 * R(1), F = 0.9 + 0.8 * R(2), g = sim.BP.g;
      st.players.forEach((p, i) => { if (i % 11 && i !== 9) { p.x = 2 + (i % 11) * 2; p.y = i < 11 ? 8 : 100; p.vx = p.vy = 0; } });
      if (st.ctrlOf[0] >= 0) st.players[st.ctrlOf[0]].ctrl = -1; st.ctrlOf[0] = 9; D.ctrl = 0;
      D.x = sx + Math.cos(a) * off; D.y = sy + Math.sin(a) * off; D.vx = D.vy = 0; D.act = 'idle';
      const v = 7 + 12 * R(3), zT = 1.5 + 0.8 * R(4), when = Math.round((F - early + 0.14 * (R(5) - 0.5)) * 60); Object.assign(b, { x: sx - Math.cos(up) * v * F, y: sy - Math.sin(up) * v * F, z: 0.3, vx: Math.cos(up) * v, vy: Math.sin(up) * v, vz: (zT - 0.3 + 0.5 * g * F * F) / F, owner: -1, spin: 0, lastTouch: 5, lastTeam: 0 });
      st.aux.passTo = k & 1 ? 9 : -1; st.aux.kickId = 5; st.aux.kickT = 0;
      let hit = false;
      for (let t = 0; t < 110 && !hit; t++) {
        const inp = createInput(), dx = sx - D.x, dy = sy - D.y, press = Math.abs(t - when) < 2;
        if (steer && t < F * 60 && Math.hypot(dx, dy) > 0.4) inputFromVector(dx, dy, false, false, inp);
        inp.shoot = press;
        hit = sim.step(st, [inp, null]).some((e) => e.kind === 'kick' && e.by === 9 && (e.type === 'header' || e.type === 'volley'));
        if (b.owner >= 0) break;
      }
      if (hit) ok++;
    }
    line += ` ${early}s ${String(Math.round(100 * ok / N)).padStart(3)}%`; all += ok; tot += N;
  }
  console.log(line);
}
console.log(`all ${(100 * all / tot).toFixed(0)} %`);
