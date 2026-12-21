// U55 probe (tools/qa/lowblock.mjs): CPU attack vs the defensive line. node tools/qa/lowblock.mjs [matches 16] [half 150]; SU_TUNE_PATCH for variants.
// decision mix by space behind the opponents' line; through balls actually kicked; goals, shots in the box, offsides.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const { loadAll, pairFor, runFunMatch } = await imp('tools/qa/fun.mjs');
const PITCH = await imp('src/game/pitch.js');
const { attackGoalY } = await imp('src/game/common.js');
const N = +(process.argv[2] ?? 16), half = +(process.argv[3] ?? 150);
const D = loadAll();
const L = PITCH.LENGTH;
const K = { 1: 'shoot', 2: 'pass', 4: 'cross', 5: 'clear', 6: 'long', 7: 'thru' };
const bins = [0, 20, 30, 45, 1e9], bn = (s) => bins.findIndex((b, k) => s >= b && s < bins[k + 1]);
const dec = bins.slice(1).map(() => ({}));
const mk = [0, 0, 0, 0, 0]; const nxt = { mate: 0, gk: 0, opp: 0, other: 0 }; let pendT = null; let thruToRunner = 0, ftTicks = 0;
let thruKick = 0, thruOk = 0, goals = 0, shots = 0, inBox = 0, offs = 0, spaceSum = 0, spaceN = 0, kicksFT = 0;
for (let k = 0; k < N; k++) {
  const [home, away] = pairFor(D.teams, k);
  let pendThru = null, lastDec = new Int8Array(22);
  const m = runFunMatch(D.T, D.teams, { seed: 1 + k, home, away, halfLength_s: half, tactics: [null, null],
    onTick: (st, evs, sim) => {
      if (sim.probe === undefined) sim.probe = { decide(ctx, state, i, bk, depth) {
        lastDec[i] = bk;
        if (depth < 0.6 * L) return;
        const t = state.players[i].team, sp = L - ctx.aiw.offLine[t];
        spaceSum += sp; spaceN++;
        const d = dec[bn(sp)], key = K[bk] ?? 'dribble'; d[key] = (d[key] ?? 0) + 1; d.n = (d.n ?? 0) + 1;
      } };
      if (st.phase === 'play' && sim.aiw) { for (let i = 0; i < 22; i++) if (sim.aiw.role[i] === 8) mk[sim.aiw.markOf[i]]++; }
      for (const e of evs) {
        if (e.kind === 'kick') {
          const p = st.players[e.by], dg = Math.abs(attackGoalY(p.team, st.half) - p.y);
          if (pendThru !== null) { const q = st.players[e.by]; if (q.team === pendThru) { thruOk++; nxt.mate++; } else if (q.role === 'GK') nxt.gk++; else nxt.opp++; pendThru = null; }
          if (dg < 0.4 * L) kicksFT++;
          if (lastDec[e.by] === 7 && e.type !== 'shot') { thruKick++; pendThru = p.team; const r = st.aux.passTo; if (r >= 0 && sim.aiw.role[r] === 8 && sim.aiw.markOf[r] >= 3) thruToRunner++; }
          if (['shot', 'volley', 'header', 'chip'].includes(e.type)) { shots++; if (dg < 16.5 && Math.abs(p.x - PITCH.CX) < 20.16) inBox++; }
        } else if (e.kind === 'phase' && e.phase === 'freekick' && st.restart?.why === 'offside') offs++;
        else if (e.kind === 'offside') offs++;
      }
    } });
  goals += m.score[0] + m.score[1];
}
const f = (v) => (v / N).toFixed(2);
console.log(process.env.SU_TUNE_PATCH ?? 'current', `goals ${f(goals)} shots ${f(shots)} inBox ${f(inBox)} thruKicks ${f(thruKick)} thruToMate ${f(thruOk)} offsides ${f(offs)} meanSpace ${(spaceSum / spaceN).toFixed(1)} runTicks/match ${mk.map((v) => (v / N).toFixed(0)).join('/')} thruToDummy ${f(thruToRunner)} next ${JSON.stringify(nxt)}`);
dec.forEach((d, k) => { const n = d.n ?? 0; if (!n) return; console.log(`space ${bins[k]}-${bins[k + 1]}: share ${(n / spaceN).toFixed(2)} ` + Object.entries(d).filter(([a]) => a !== 'n').map(([a, v]) => `${a} ${(v / n * 100).toFixed(1)}%`).join(' ')); });
