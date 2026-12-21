#!/usr/bin/env node
// u57-fk-setup.mjs — U57 (owner: "improve how players line up at a free kick near the box: walls, the rest marking").
// Headless AI-vs-AI (Node, the real sim): at the kick of every free kick within --near m of the attacked goal it
// measures the wall (defenders 8.5–12.5 m from the ball within ±3 m of the ball→goal line), the taking team's
// players in the box (not the taker), the defenders in the box, and how many box attackers are marked (a
// defender within --mark m who is goal-side of him) — and how many defenders stand idle (outside the wall, more
// than 6 m from every attacker and outside the box).
//   node tools/qa/u57-fk-setup.mjs [--matches 20] [--near 32] [--mark 2.5] [--staged] [--set path=value ...]
// --staged: per match, after 20 s of play, free kicks are awarded at 18 / 23 / 28 m and −30° / 0 / +30° from the
// attacked goal (team = alternate), each measured at its kick (more samples than the few real ones).
import { loadData, matchSetup } from '../../tests/helpers/sim-harness.mjs';
import { createMatch } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
import { CX, LENGTH, PENALTY_BOX, GOAL } from '../../src/game/pitch.js';
import { attackGoalY } from '../../src/game/common.js';
import { award } from '../../src/game/rules.js';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const { T, teams } = loadData();
argv.forEach((a, i) => { if (a !== '--set') return; const [p, v] = argv[i + 1].split('='); const ks = p.split('.'); let o = T; for (let k = 0; k < ks.length - 1; k++) o = o[ks[k]] ??= {}; let val; try { val = JSON.parse(v); } catch { val = v; } o[ks.at(-1)] = val; });
const N = Number(opt('matches', 20)), NEAR = Number(opt('near', 32)), MARK = Number(opt('mark', 2.5));
const pairs = [['BRA', 'ARG'], ['ENG', 'FRA'], ['GER', 'ITA'], ['ESP', 'NED']];
const acc = { n: 0, wall: 0, att: 0, def: 0, marked: 0, idle: 0, wall0: 0 };
for (let m = 0; m < N; m++) {
  const [h, a] = pairs[m % pairs.length];
  const st = createMatch(matchSetup(teams, { seed: 100 + m, home: h, away: a, humans: [null, null] })), sim = createSim(T);
  if (opt('staged', null) !== null || argv.includes('--staged')) { staged(st, sim, m); continue; }
  let prevPh = '', snap = null;
  for (let t = 0; t < 2 * 150 * 60 + 600 && st.phase !== 'end'; t++) {
    if (st.phase === 'freekick' && st.restart) {
      const r = st.restart, gy = attackGoalY(r.team, st.half), d = Math.hypot(CX - r.x, gy - r.y);
      if (d < NEAR) snap = measure(st, r, gy);
    }
    sim.step(st, [null, null]);
    if (prevPh === 'freekick' && st.phase === 'play' && snap) { for (const k in snap) acc[k] += snap[k]; acc.n++; snap = null; }
    prevPh = st.phase;
  }
}
function staged(st, sim, m) {
  for (let t = 0; t < 1200; t++) sim.step(st, [null, null]);
  let k = 0;
  for (const dm of [18, 23, 28]) for (const ang of [-30, 0, 30]) {
    const team = (m + k++) & 1;
    for (let g = 0; g < 600 && st.phase !== 'play'; g++) sim.step(st, [null, null]);
    if (st.phase !== 'play') return;
    const gy = attackGoalY(team, st.half), sgn = gy > LENGTH / 2 ? -1 : 1, a = ang * Math.PI / 180;
    const x = CX + Math.sin(a) * dm, y = gy + sgn * Math.cos(a) * dm;
    if (!sim.events) sim.events = [];
    st.ball.owner = -1;
    award(sim, st, 'freekick', team, x, y);
    let snap = null;
    for (let g = 0; g < 900 && st.phase === 'freekick'; g++) { snap = measure(st, st.restart, gy); sim.step(st, [null, null]); }
    if (snap) { for (const q in snap) acc[q] += snap[q]; acc.n++; }
    for (let g = 0; g < 240; g++) sim.step(st, [null, null]);
  }
}
function measure(st, r, gy) {
  const b = st.ball, ux = (CX - b.x), uy = (gy - b.y), ul = Math.hypot(ux, uy), nx = ux / ul, ny = uy / ul;
  const inBox = (q) => Math.abs(q.x - CX) <= PENALTY_BOX.width / 2 && Math.abs(q.y - gy) <= PENALTY_BOX.depth;
  const o = 1 - r.team; let wall = 0, def = 0, att = 0, marked = 0, idle = 0;
  const atk = [];
  for (let j = r.team * 11 + 1; j < r.team * 11 + 11; j++) { const q = st.players[j]; if (q.sentOff || j === r.takerId) continue; if (inBox(q)) { att++; atk.push(q); } }
  for (let j = o * 11 + 1; j < o * 11 + 11; j++) {
    const q = st.players[j]; if (q.sentOff) continue;
    const dx = q.x - b.x, dy = q.y - b.y, along = dx * nx + dy * ny, side = Math.abs(-dx * ny + dy * nx);
    const isWall = along > 8.5 && along < 12.5 && side < 3;
    if (isWall) wall++; else if (inBox(q)) def++;
    let near = 1e9; for (let k = r.team * 11 + 1; k < r.team * 11 + 11; k++) { const p = st.players[k]; if (!p.sentOff && k !== r.takerId) near = Math.min(near, Math.hypot(p.x - q.x, p.y - q.y)); }
    if (!isWall && !inBox(q) && near > 6) idle++;
  }
  for (const p of atk) {
    let ok = false;
    for (let j = o * 11 + 1; j < o * 11 + 11; j++) { const q = st.players[j]; if (q.sentOff) continue; if (Math.hypot(q.x - p.x, q.y - p.y) <= MARK && Math.abs(gy - q.y) <= Math.abs(gy - p.y) + 0.5) { ok = true; break; } }
    if (ok) marked++;
  }
  return { wall, att, def, marked, idle, wall0: wall === 0 ? 1 : 0 };
}
const f = (v) => (acc.n ? (v / acc.n).toFixed(2) : '-');
console.log(`free kicks within ${NEAR} m: ${acc.n} (${N} matches) | wall ${f(acc.wall)} (no wall ${f(acc.wall0)}) | attackers in box ${f(acc.att)}, marked ${f(acc.marked)} (${acc.att ? Math.round(100 * acc.marked / acc.att) : '-'} %) | defenders in box ${f(acc.def)} | idle defenders ${f(acc.idle)}`);
