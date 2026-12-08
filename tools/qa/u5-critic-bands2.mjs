// U5/tactics-critic probe (see docs/tracking/rounds/U5/critic/tactics-critic.md). Run from the repo root.
import { loadAll, runFunMatch, pairFor } from './fun.mjs';
const PITCH = await import('../../src/game/pitch.js');
const { ownGoalY } = await import('../../src/game/common.js');
const TAC = await import('../../src/game/tactics.js');
const D = await loadAll(); const N = +(process.argv[2] ?? 40); const L = PITCH.LENGTH;
let maxClock = [0, 0, 0];
function run(on) {
  const saved = D.T.tactics.adjust.eval_s; if (!on) D.T.tactics.adjust.eval_s = 1e9;
  const r = { aheadLine: 0, aheadN: 0, behindShots: 0, behindT: 0, bandTicks: [0,0,0,0,0], changes: 0 };
  for (let k = 0; k < N; k++) {
    const [home, away] = pairFor(D.teams, k); const shots = [0, 0], lastAdj = [0, 0];
    runFunMatch(D.T, D.teams, { seed: 1 + k, home, away, halfLength_s: 150, offside: true, difficulty: 'normal', tactics: 'auto',
      onTick: (st, ev, sim) => {
        maxClock[st.half] = Math.max(maxClock[st.half], st.clock);
        const c = st.half === 2 && st.clock < 150 ? 150 + st.clock : st.clock;   // clock per half or cumulative
        const gm = c / 300 * 90;
        for (let t = 0; t < 2; t++) {
          const adj = t ? st.aux.adj1 : st.aux.adj0; if (adj !== lastAdj[t]) { r.changes++; lastAdj[t] = adj; }
          const ns = t ? st.aux.shots1 : st.aux.shots0, diff = st.score[t] - st.score[1 - t];
          if (st.phase === 'play') {
            r.bandTicks[TAC.adjBand(adj)]++;
            if (diff > 0 && gm >= 65) { const b = st.ball; if (b.owner >= 0 && st.players[b.owner].team === 1 - t) {
              const og = ownGoalY(t, st.half); let s = 0, n = 0;
              for (let i = t*11+1; i < t*11+11; i++) { const p = st.players[i]; if (p.role === 'DF' && !p.sentOff) { s += og === 0 ? p.y : L - p.y; n++; } }
              r.aheadLine += s / n; r.aheadN++; } }
            if (diff < 0 && gm >= 60) { r.behindShots += ns - shots[t]; r.behindT += sim.dt; }
          }
          shots[t] = ns;
        }
      } });
  }
  D.T.tactics.adjust.eval_s = saved; return r;
}
for (const on of [false, true]) { const r = run(on);
  console.log(on ? 'ON ' : 'OFF', 'ahead≥65 line', (r.aheadLine / r.aheadN).toFixed(1), 'n', r.aheadN, '| behind≥60 shots/min(real)', (60 * r.behindShots / r.behindT).toFixed(2), 'shots', r.behindShots, '| band ticks', r.bandTicks.join('/'), 'changes', r.changes); }
console.log('maxClock', maxClock);
