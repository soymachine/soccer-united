#!/usr/bin/env node
// u66-zones.mjs — do the players do what the tactical board says? (U66, docs/design/tactics-zones.md)
//
//   node tools/qa/u66-zones.mjs [--case none|winger|shapes|allout|lowblock] [--matches 6] [--half 90] [--seed0 1] [--form 4-3-3]
//
// CPU v CPU, team 0 with the case's drawings, team 1 as always. Per outfield slot and phase: the drawn spot, where he
// was on average with the ball's own movement taken out (as if the ball were on the centre spot), the share of the
// time inside his zone (+3 m), his stamina at the end; and the score, shots and possession of both sides.
import { loadAll, runFunMatch, pairFor } from './fun.mjs';
import { emptyZones, setZone, getZone, applyShape, formationSpot, sizeRect, SHAPES, ATT, DEF } from '../../src/game/zones.js';
import { attackSign, ownGoalY } from '../../src/game/common.js';
import { CX, CY, WIDTH, PITCH_SCALE } from '../../src/game/pitch.js';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const { T, teams } = loadAll(), form = arg('form', '4-3-3'), slots = T.formations[form].slots, kase = arg('case', 'winger');
const idx = (ph, name) => SHAPES[ph].findIndex((s) => s.name === name);
function drawings() {
  const z = emptyZones(), wide = slots.findIndex((s) => s.tag === 'RW' || s.tag === 'RM');
  if (kase === 'winger') setZone(z, wide, DEF, { x: 60, d: 32, ...sizeRect(1, 60, 32), freedom: 0, effort: 1 });
  if (kase === 'shapes') { applyShape(T, slots, z, ATT, idx(ATT, '3-2-5')); applyShape(T, slots, z, DEF, idx(DEF, '4-4-2')); }
  if (kase === 'allout') { applyShape(T, slots, z, ATT, idx(ATT, '3-1-6')); applyShape(T, slots, z, DEF, idx(DEF, '4-3-3')); }
  if (kase === 'lowblock') { applyShape(T, slots, z, ATT, idx(ATT, '4-3-3')); applyShape(T, slots, z, DEF, idx(DEF, '5-4-1')); }
  return kase === 'none' ? null : z;
}
const z = drawings(), N = +arg('matches', 6), seed0 = +arg('seed0', 1);
const acc = Array.from({ length: 11 }, () => [0, 1].map(() => ({ x: 0, d: 0, n: 0, inz: 0 })));
const sum = { gf: 0, ga: 0, sf: 0, sa: 0, pos: 0, stam: new Array(11).fill(0) };
for (let m = 0; m < N; m++) {
  const [home, away] = pairFor(teams, m);
  let since = 0, last = -1, end = null;
  const r = runFunMatch(T, teams, { seed: seed0 + m, home, away, halfLength_s: +arg('half', 90), formations: [form, '4-4-2'], tactics: 'auto', zones: [z, null],
    onTick(st, evs, sim) {
      end = st;
      if (st.phase !== 'play') { since = 0; return; }
      const ph = sim.znPh[0];
      if (ph !== last) { last = ph; since = 0; }
      if (++since < 180 || st.tick % 12) return;                    // 3 s after the ball changed hands: he has had time to get there
      const sgn = attackSign(0, st.half), og = ownGoalY(0, st.half), F = sim.AIt[0].formations, bd = (st.ball.y - og) * sgn;
      for (let k = 1; k < 11; k++) {
        const p = st.players[k]; if (p.sentOff || st.ball.owner === k) continue;
        const ax = (sgn < 0 ? p.x : WIDTH - p.x) / PITCH_SCALE, d = ((p.y - og) * sgn) / PITCH_SCALE, a = acc[k][ph], v = getZone(z, k, ph);
        const bx = (sgn < 0 ? st.ball.x - CX : CX - st.ball.x) / PITCH_SCALE;
        a.x += ax - bx * F.follow[0]; a.d += d - ((bd - CY) / PITCH_SCALE) * F.follow[1]; a.n++;
        if (v && ax > v.x0 - 3 && ax < v.x1 + 3 && d > v.d0 - 3 && d < v.d1 + 3) a.inz++;
      }
    } });
  sum.gf += r.score[0]; sum.ga += r.score[1]; sum.sf += r.shots[0]; sum.sa += r.shots[1]; sum.pos += r.possT[0] / (r.possT[0] + r.possT[1]);
  for (let k = 1; k < 11; k++) sum.stam[k] += end.players[k].stamina;
}
console.log(`${kase} ${form}: goals ${sum.gf}-${sum.ga}, shots ${(sum.sf / N).toFixed(1)}-${(sum.sa / N).toFixed(1)} a match, possession ${(100 * sum.pos / N).toFixed(0)} %`);
for (let k = 1; k < 11; k++) {
  const f = (ph) => { const a = acc[k][ph], v = getZone(z, k, ph), s = v || formationSpot(T, slots[k], ph); return `${v ? 'drawn' : 'form.'} ${String(s.x).padStart(2)},${String(s.d).padStart(2)}  was ${(a.x / a.n).toFixed(0).padStart(3)},${(a.d / a.n).toFixed(0).padStart(3)}${v ? `  in zone ${(100 * a.inz / a.n).toFixed(0)} %` : ''}`; };
  console.log(`${slots[k].tag.padEnd(4)} WITH ${f(0).padEnd(42)} WITHOUT ${f(1).padEnd(42)} stamina ${(sum.stam[k] / N).toFixed(2)}`);
}
