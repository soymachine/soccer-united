// cpu-plan.js — U67 (D-U67-1): the drawing of a CPU team: spots and zones in both phases and its set plays, from its
// style, its men and the rival. Called by tactics.autoTactic at kick-off; pure and deterministic (no PRNG).
//
//   cpuPlan(T, { formation, xi, oppXi, oppSlots, preset, rec, difficulty, seed }) → a drawing (zones.js), why [text]
//
// easy: the formation decides, as always. normal: a shape per phase and set plays that suit the men. hard: also reads the
// rival: the full back in front of their fastest wide man stays home, and tired legs are spared.

import { ATT, DEF, SHAPES, SLOTS, emptyZones, applyShape, getZone, setZone, formationSpot, sizeRect } from './zones.js';
import { SETPLAYS, applySet } from './setplays.js';

/** Shape names per style: [with the ball, without it]; null = the men decide (menShape). */
const STYLE = {
  'presion-alta': ['4-3-3', '4-3-3'], asfixia: ['3-4-3', '4-3-3'], cerrojo: [null, '5-3-2'], posesion: ['3-2-5', '4-1-4-1'],
  'juego-directo': ['4-2-4', '4-4-2'], 'ataque-total': ['4-2-4', '4-3-3'],
};
const at = (p, a) => (typeof p?.[a] === 'number' ? p[a] : 5);
const idx = (ph, name) => SHAPES[ph].findIndex((s) => s.name === name);
const mean = (l, a) => l.reduce((s, p) => s + at(p, a), 0) / Math.max(1, l.length);

/** The shape that suits the eleven: full backs, forwards and passers. '' = the formation is best left alone. */
function menShape(ph, slots, xi, low) {
  const of = (r) => xi.filter((_, k) => k && slots[k].role === r), df = of('DF').length, fw = of('FW').length;
  if (ph === DEF) return df >= 5 ? (low ? '5-4-1' : '5-3-2') : df < 4 ? '' : fw >= 2 && !low ? '4-4-2' : low ? '4-5-1' : '4-1-4-1';
  if (low || df < 4) return '';
  const pass = mean([...of('DF'), ...of('MF')], 'passing'), wide = mean(xi.filter((_, k) => k && slots[k].role !== 'DF' && Math.abs(slots[k].x - 34) > 14), 'speed');
  return pass >= 6.8 ? '3-2-5' : wide >= 7 ? '4-3-3' : '';
}

export function cpuPlan(T, { formation, xi, oppXi = null, oppSlots = null, preset, rec, difficulty = 'normal', seed = 0 }) {
  const z = emptyZones(), why = [], slots = T.formations[formation]?.slots;
  if (difficulty === 'easy' || !slots || xi.length !== SLOTS) return { zones: z, why };
  const st = STYLE[preset] || [null, null], low0 = (rec?.block ?? 2) <= 0, out = xi.slice(1);
  // the shape of each phase; the depth of a drawn block follows the team's own block axis in the match
  for (const ph of [ATT, DEF]) { const sh = st[ph] || menShape(ph, slots, xi, low0); if (!sh) continue; applyShape(T, slots, z, ph, idx(ph, sh)); why.push(`${sh} ${ph ? 'without' : 'with'} the ball`); }
  // who runs back: a forward with poor legs saves them, a wide man with good ones helps his full back
  for (let k = 1; k < SLOTS; k++) {
    const v = getZone(z, k, DEF); if (!v) continue;
    const e = at(xi[k], 'endurance'), wide = Math.abs(v.x - 34) > 18;
    if (slots[k].role === 'FW' && e < 6) setZone(z, k, DEF, { ...v, effort: 2 });
    else if (wide && slots[k].role !== 'DF' && e >= 7.5) setZone(z, k, DEF, { ...v, effort: 1 });
  }
  if (difficulty === 'hard' && oppXi && oppSlots) {
    // their fastest wide man: the full back on that side does not go up
    let w = -1; for (let k = 1; k < SLOTS; k++) if (oppSlots[k].role !== 'DF' && Math.abs(oppSlots[k].x - 34) > 16 && (w < 0 || at(oppXi[k], 'speed') > at(oppXi[w], 'speed'))) w = k;
    if (w > 0 && at(oppXi[w], 'speed') >= 7.5) {
      const side = 68 - oppSlots[w].x; let b = -1;
      for (let k = 1; k < SLOTS; k++) if (slots[k].role === 'DF' && Math.abs(slots[k].x - 34) > 14 && (slots[k].x - 34) * (side - 34) > 0) b = k;
      if (b > 0) { const s = getZone(z, b, ATT) || formationSpot(T, slots[b], ATT), d = Math.min(s.d, 38); setZone(z, b, ATT, { x: s.x, d, ...sizeRect(1, s.x, d), freedom: 1, effort: 0 }); why.push('a full back stays with their fast wide man'); }
    }
  }
  // set plays: the best headers decide how many go up, the rival's how they are marked
  const attr = (k, a) => at(xi[k], a), top = (l) => l.map((p) => at(p, 'heading')).sort((a, b) => b - a).slice(0, 4).reduce((a, b) => a + b, 0) / 4;
  const air = top(out), oa = oppXi ? top(oppXi.slice(1)) : 6.5, pass = Math.max(...out.map((p) => at(p, 'passing'))), low = (rec?.block ?? 2) <= 1;
  const pick = (kind, name) => { applySet(z, kind, SETPLAYS[kind].findIndex((s) => s.name === name), attr); };
  pick(0, low ? 'SAFE' : (rec?.corners ?? 1) >= 2 || air < 6 ? 'SHORT CORNER' : air >= 8 ? 'CROWD THE KEEPER' : (seed & 1) ? 'NEAR POST' : 'FAR POST');
  pick(1, preset === 'contragolpe' && mean(out.filter((_, i) => slots[i + 1].role === 'FW'), 'speed') >= 7.5 ? 'THREE STAY UP' : oa > air + 0.6 ? 'MAN TO MAN' : air >= 7.5 ? 'ZONAL' : 'MIXED');
  pick(2, low ? 'SAFE' : air >= 8 ? 'SIX IN THE BOX' : pass >= 8 || air >= 6.5 ? 'FOUR IN THE BOX' : 'REBOUND');
  pick(3, low ? 'TWO STAY UP' : (rec?.block ?? 2) >= 4 ? 'HIGH LINE' : oa > air ? 'WALL AND MEN' : 'WALL AND ZONE');
  return { zones: z, why };
}
