#!/usr/bin/env node
// u72-tackle.mjs — U72 (owner: "if the slide hits the ball it must come off it; today it almost never does"): what the ball does
// after a slide, a human defender sliding at a CPU carrier from the front / side / behind (one duel per trial, no other player near).
//   node tools/qa/u72-tackle.mjs [--n 60] [--set path=v ...]
// touch = the slide met the ball; v10 = ball speed 10 ticks later; travel = how far from the contact spot it is 0.5 s later;
// stuck = still within 2.5 m of it then; foul = whistle.
import { loadData, matchSetup } from '../../tests/helpers/sim-harness.mjs';
import { createMatch, createInput, inputFromVector } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const { T, teams } = loadData();
argv.forEach((a, i) => { if (a !== '--set') return; const [p, v] = argv[i + 1].split('='), ks = p.split('.'); let o = T; for (const k of ks.slice(0, -1)) o = o[k]; o[ks.at(-1)] = JSON.parse(v); });
const N = +opt('n', 60);
for (const [name, rel] of [['front', 0], ['side', 90], ['behind', 180]]) for (const run of [0, 5]) {
  const r = { touch: 0, foul: 0, none: 0, v: 0, tr: 0, stuck: 0, back: 0 };
  for (let k = 0; k < N; k++) {
    const st = createMatch(matchSetup(teams, { seed: 100 + k, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })), sim = createSim(T);
    for (let t = 0; t < 2000 && st.phase !== 'play'; t++) sim.step(st, [null, null]);
    st.players.forEach((p, i) => { if (i % 11 && i !== 6 && i !== 18) { p.x = 2 + (i % 11) * 2; p.y = i < 11 ? 3 : 101; p.vx = p.vy = 0; } });
    const D = st.players[6], C = st.players[18], b = st.ball, cx = 40, cy = 52, fa = 0.7 * k;   // he faces fa
    if (st.ctrlOf[0] >= 0) st.players[st.ctrlOf[0]].ctrl = -1; st.ctrlOf[0] = 6; D.ctrl = 0;
    C.x = cx; C.y = cy; C.face = fa; C.vx = Math.cos(fa) * run; C.vy = Math.sin(fa) * run; C.act = 'dribble'; C.actT = 0;
    b.x = cx + Math.cos(fa) * 0.7; b.y = cy + Math.sin(fa) * 0.7; b.z = 0; b.vx = C.vx; b.vy = C.vy; b.vz = 0; b.owner = 18; b.lastTouch = 18; b.lastTeam = 1; b.flags = 0; st.aux.passTo = -1;
    const a = fa + rel * Math.PI / 180, R = 2.6; D.x = b.x + Math.cos(a) * R + C.vx * 0.15; D.y = b.y + Math.sin(a) * R + C.vy * 0.15; D.vx = D.vy = 0; D.act = 'idle';
    let hit = null;
    for (let t = 0; t < 70; t++) {
      const inp = createInput(); if (t < 2) inputFromVector(b.x + b.vx * 0.2 - D.x, b.y + b.vy * 0.2 - D.y, false, t === 0, inp);
      const ev = sim.step(st, [inp, null]);
      if (st.phase === 'foul' || ev.some((e) => e.kind === 'foul')) { if (!hit) { r.foul++; hit = 'f'; break; } }
      if (!hit && ev.some((e) => e.kind === 'tackle' && e.won && e.slide)) hit = { x: b.x, y: b.y, t };
      if (hit && t === hit.t + 10) r.v += Math.hypot(b.vx, b.vy);
      if (hit && t === hit.t + 30) { const d = Math.hypot(b.x - hit.x, b.y - hit.y); r.tr += d; if (d < 2.5) r.stuck++; if (b.owner >= 11) r.back++; }
    }
    if (!hit) r.none++; else if (hit !== 'f') r.touch++;
  }
  const n = r.touch || 1; console.log(`${name.padEnd(7)} run ${run}  touch ${(100 * r.touch / N).toFixed(0)}%  foul ${(100 * r.foul / N).toFixed(0)}%  nothing ${(100 * r.none / N).toFixed(0)}% | v10 ${(r.v / n).toFixed(1)} m/s  travel ${(r.tr / n).toFixed(1)} m  stuck ${(100 * r.stuck / n).toFixed(0)}%  carrier has it again ${(100 * r.back / n).toFixed(0)}%`);
}
