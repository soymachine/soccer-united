#!/usr/bin/env node
// u68-elastico-odds.mjs — U68: does a change of the elastico make it stronger or weaker? CPU matches in which a carrier
// who runs at an opponent (ahead, 1.2–2.8 m) is made to start one; counts who has the ball when the move ends and which team has
// it (or touched it last) 1.5 s after the start.
//   node tools/qa/u68-elastico-odds.mjs [--root dir] [--from 1] [--to 6]
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const R = arg('root', new URL('../..', import.meta.url).pathname.replace(/\/$/, '')); process.chdir(R);
const { loadData } = await import(`${R}/tests/helpers/sim-harness.mjs`), { matchSetup } = await import(`${R}/src/game/teams.js`);
const { createMatch } = await import(`${R}/src/game/state.js`), { createSim } = await import(`${R}/src/game/sim.js`), { canSkill, startSkill, stepoverSide } = await import(`${R}/src/game/skills.js`);
const { T, teams } = loadData(), res = { n: 0, endOwn: 0, endLoose: 0, endLost: 0, kept: 0, lost: 0 };
for (let seed = +arg('from', 1); seed <= +arg('to', 6); seed++) {
  const st = createMatch(matchSetup(teams, { seed, home: seed % teams.length, away: (seed + 5) % teams.length, humans: [null, null], halfLength_s: 120, T, auto: [true, true] })), sim = createSim(T), ctx = sim.ctx || sim;
  let w = null;
  for (let t = 0; t < 13000 && st.phase !== 'end'; t++) {
    sim.step(st, [null, null]);
    const o = st.ball.owner;
    if (w) {
      if (st.phase !== 'play') { w = null; continue; }
      if (!w.end && st.players[w.i].act !== 'skill') { w.end = 1; if (o === w.i) res.endOwn++; else if (o < 0) res.endLoose++; else res.endLost++; }   // at the end of the move
      if (st.tick - w.t >= 90) { res.n++; if ((o < 0 ? st.ball.lastTeam : st.players[o].team) === st.players[w.i].team) res.kept++; else res.lost++; w = null; }
      continue;
    }
    if (o < 0 || !canSkill(ctx, st, o)) continue;
    const p = st.players[o], v = Math.hypot(p.vx, p.vy); if (v < 3) continue;
    const near = st.players.some((q) => { if (q.team === p.team || q.role === 'GK') return false; const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy); return d > 1.2 && d < 2.8 && (dx * p.vx + dy * p.vy) / (d * v) > 0.7; });
    if (!near) continue;
    const run = Math.atan2(p.vy, p.vx); startSkill(ctx, st, o, 4 | stepoverSide(ctx, st, o, run), run, run); w = { t: st.tick, i: o };
  }
}
console.log(JSON.stringify(res));
