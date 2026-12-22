#!/usr/bin/env node
// freekick-probe.mjs — free kicks near the area (U73): men in the wall at the kick, and what the shot becomes.
//   node tools/qa/freekick-probe.mjs [--mode cpu|human] [--n 8] [--part 0/4]
//   human: grid of the bar (0.1 .. 1) x aim (goal centre ± 2.4 m) by distance; cpu: the CPU takes them.
import fs from 'node:fs';
import { loadData, matchSetup } from '../../tests/helpers/sim-harness.mjs';
import { createMatch, createInput } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
import { award } from '../../src/game/rules.js';
import { fkNear } from '../../src/game/actions.js';
import { attackGoalY, atan2 } from '../../src/game/common.js';
import { setProfile, pitchPreset, CX, GOAL } from '../../src/game/pitch.js';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
setProfile('default');
const { T, teams } = loadData(), mode = arg('mode', 'cpu'), N = +arg('n', 8), [part, parts] = arg('part', '0/1').split('/').map(Number);
const merge = (a, b) => { for (const k in b) if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k]) merge(a[k], b[k]); else a[k] = b[k]; };
merge(T, JSON.parse(arg('set', '{}')));   // --set '{"gameplay":{"keeper":{...}}}': try other tuning
const SPOTS = [[0, 18], [-8, 20], [10, 24], [-4, 28], [6, 33]], BARS = arg('bars', '0.1,0.2,0.3,0.4,0.5,0.6,0.7,0.8,0.9,1').split(',').map(Number), AIMS = arg('aims', '-2.8,0,2.8').split(',').map(Number);
const out = {}; let id = 0;
function run(seed, dx, dy, f, tx) {
  const human = mode === 'human';
  const st = createMatch(matchSetup(teams, { seed, home: 'BRA', away: 'GER', halfLength_s: 150, pitchScale: pitchPreset('huge').pitchScale, T, humans: [human ? { team: 0 } : null, null], auto: [true, true] }));
  const sim = createSim(T), inp = createInput(); let gy = 0;
  for (let i = 0; i < 240; i++) sim.step(st, [inp, null]);
  gy = attackGoalY(0, st.half);
  award(sim.ctx ?? sim, st, 'freekick', 0, CX + dx, gy + (gy > 1 ? -dy : dy));
  let wall = -1, res = 'none', t = 0, z = NaN, best = 1e9, dived = 0, seen = 0;
  for (let i = 0; i < 60 * 14; i++) {
    const tk = st.restart?.takerId;
    if (wall < 0 && human && st.phase === 'freekick' && st.aux.spWait === 0) {
      st.ctl[0].aim = atan2(gy - st.ball.y, CX + tx - st.ball.x);
      const hold = Math.round(f * T.gameplay.kicks.fkShot.barTime_s * 60);
      inp.shoot = t < Math.max(1, hold); t++;
    } else inp.shoot = false;
    const was = st.phase, py = st.ball.y, pz = st.ball.z, ev = sim.step(st, [human ? inp : null, null]) || [];
    if (wall < 0 && was === 'freekick' && ev.some((e) => e.kind === 'kick')) {
      wall = st.players.slice(11).filter((q, k) => k && !q.sentOff && Math.abs(Math.hypot(q.x - st.ball.x, q.y - st.ball.y) - 9.15) < 1.3 && Math.abs(Math.atan2((q.x - st.ball.x) * (gy - st.ball.y) - (q.y - st.ball.y) * (CX - st.ball.x), (q.x - st.ball.x) * (CX - st.ball.x) + (q.y - st.ball.y) * (gy - st.ball.y))) < 0.3).length;
      t = 0; res = 'other'; if (!ev.some((e) => e.kind === 'kick' && e.type === 'shot')) { res = 'pass'; break; }
    }
    if (wall >= 0) {
      t++;
      if (st.players[11].act === 'dive' || st.players[11].act === 'catch') dived = 1;
      if (ev.some((e) => e.kind === 'goal')) { res = 'goal'; break; }
      if (ev.some((e) => e.kind === 'save' || e.kind === 'catch') || (st.ball.lastTouch === 11 && t > 3)) { res = 'save'; break; }
      if ((py - gy) * (st.ball.y - gy) <= 0 && res === 'other') { res = st.ball.z > GOAL.crossbarZ ? 'over' : 'wide'; z = st.ball.z; if (st.ball.z > GOAL.crossbarZ || Math.abs(st.ball.x - CX) > GOAL.halfWidth) break; res = 'other'; }
      if (st.ball.lastTouch > 11 && t < 60) { res = 'wall'; break; }
      if (t > 200) break;
    }
  }
  return [wall, res, dived];
}
for (const [dx, dy] of SPOTS) for (const f of mode === 'human' ? BARS : [0]) for (const tx of mode === 'human' ? AIMS : [0]) for (let s = 0; s < (mode === 'human' ? Math.ceil(N / 4) : N); s++) {
  if (id++ % parts !== part) continue;
  const [w, r, dv] = run(100 + s * 13 + Math.round(dy), dx, dy, f, tx), k = mode === 'human' ? (arg('by') === 'aim' ? `x${tx} f${f}` : `d${dy} f${f}`) : `d${dy}`;
  const o = out[k] || (out[k] = { wall: [], r: {}, noDive: 0 }); o.wall.push(w); o.r[r] = (o.r[r] || 0) + 1; if (!dv && r === 'goal') o.noDive++;   // a goal and the keeper only watched
}
console.log(JSON.stringify(out));
