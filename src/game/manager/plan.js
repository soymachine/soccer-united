// manager/plan.js — U67 (D-U67-3): what the user's saved tactic is worth in a SIMULATED match. The quick engine knows
// nothing about shapes, so the tactic is read once, against this rival, and becomes two factors: the goals the user
// scores and the goals he concedes (each ±25 % at most). No free lunch: more men forward = more goals at both ends; a
// style only pays when these players can play it better than this rival can stop it. Pure, no PRNG.
//
//   planOf(T, { team, opp, form, rec, duty, zones, lineup }) → { f, a, why: [{ s, v }] }
//        f, a = factors on goals for / against; why, the biggest first: v > 0 helps, < 0 hurts, 0 = cuts both ways
//   Nothing saved → no plan → exactly the results of before. PLAN = the numbers (docs/design/tactics-zones.md).

import { teamProfile, autoTactic, roleSuitability, dutiesFor } from '../tactics.js';
import { ATT, DEF, SLOTS, zoneAdvice, zoneOrAuto, getZone, getSet, hasSet, hasSpots } from '../zones.js';
import { clamp, exp } from '../../engine/math/dmath.js';

export const PLAN = Object.freeze({ max: 0.22, risk: 0.1, press: 0.07, line: 0.08, low: 0.05, build: 0.06, direct: 0.05, counter: 0.06, roles: 0.05, hole: 0.05, legs: 0.03, set: 0.02 });
/** The usual value of each index of teamProfile (the mean of the shipped teams): a line of 5.6 is as good as a counter of 6.7. */
const MU = Object.freeze({ line: 5.64, press: 6.01, poss: 5.8, low: 6.96, counter: 6.7, aerial: 6.34 });
const centred = (p) => { const o = {}; for (const k in MU) o[k] = p[k] - MU[k]; return o; };
const num = (p, a) => (typeof p?.[a] === 'number' ? p[a] : 5);
const mean = (l) => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length);
/** A difference of indexes (1..10) → −1..1. */
const edge = (d) => clamp(d / 2, -1, 1);

export function planOf(T, { team, opp, form, rec, duty, zones = null, lineup }) {
  const F = T.formations[form], why = [];
  if (!F?.slots || !rec) return null;
  const by = new Map(team.players.map((p) => [p.num, p])), xi = (lineup || []).map((n) => by.get(n));
  if (xi.length !== SLOTS || xi.some((p) => !p)) return null;
  const own = centred(teamProfile(team, lineup, form, T)), cpu = autoTactic(T, opp, team, { difficulty: 'normal', plan: false }), his = centred(cpu.profile), R = cpu.rec;
  let f = 0, a = 0;
  const add = (df, da, s) => { f += df; a += da; const net = df - da, big = Math.max(Math.abs(df), Math.abs(da)); if (big >= 0.012 && s) why.push({ s, v: Math.abs(net) < 0.4 * big ? 0 : net, big }); };

  // how many go forward: the block, who stays behind, the drawn shape with the ball
  const dep = (ph) => { let t = 0; for (let k = 1; k < SLOTS; k++) t += zoneOrAuto(T, F.slots, zones, k, ph).d; return t / 10; };
  const base = (ph) => { let t = 0; for (let k = 1; k < SLOTS; k++) t += zoneOrAuto(T, F.slots, null, k, ph).d; return t / 10; };
  const up = hasSpots(zones) ? clamp((dep(ATT) - base(ATT)) / 10, -1, 1) : 0, back = hasSpots(zones) ? clamp((dep(DEF) - base(DEF)) / 10, -1, 1) : 0;
  const risk = clamp(0.35 * (rec.block - 2) - 0.12 * rec.rest + 0.5 * up + 0.2 * back, -1, 1);
  add(PLAN.risk * risk, PLAN.risk * risk, risk > 0 ? 'MANY MEN FORWARD: MORE GOALS AT BOTH ENDS' : 'FEW MEN FORWARD: FEWER GOALS AT BOTH ENDS');
  // pressing: legs and tackling against their feet
  const pr = clamp((rec.press - 2) / 2 + (rec.afterLoss > 0 ? 0.25 : 0), -1, 1);
  if (pr > 0) { const e = clamp(edge(own.press - his.poss) + 0.4, -1, 1) * pr; add(PLAN.press * e, -PLAN.press * e, e > 0 ? 'YOUR PRESSING WINS THE BALL HIGH' : 'THEY PLAY THROUGH YOUR PRESSING'); }
  // the line: pace behind it against their pace
  const hi = clamp((rec.block - 2) / 2 + (rec.line - 2) / 4 + 0.4 * back, -1, 1);
  if (hi > 0) { const e = edge(own.line - his.counter) * hi; add(0, -PLAN.line * e, e > 0 ? 'A HIGH LINE THEY CANNOT RUN BEHIND' : 'FAST FORWARDS BEHIND YOUR HIGH LINE'); }
  else if (hi < 0) { const e = edge(own.low - Math.max(his.poss, his.aerial)) * -hi; add(0, -PLAN.low * e, e > 0 ? 'YOUR LOW BLOCK HOLDS' : 'THEY FIND THE WAY INTO YOUR LOW BLOCK'); }
  // with the ball
  const dir = clamp((rec.directness - 2) / 2 + (rec.buildUp - 1) / 2, -1, 1);
  if (dir < 0) { const e = edge(own.poss - his.press) * -dir; add(PLAN.build * e, -0.4 * PLAN.build * e, e > 0 ? 'SHORT PASSING: THEY RUN AFTER THE BALL' : 'SHORT PASSING UNDER THEIR PRESSING: BALLS LOST'); }
  if (dir > 0) { const e = edge(own.aerial - his.low) * dir; add(PLAN.direct * e, 0, e > 0 ? 'LONG BALLS: YOUR STRIKERS WIN THEM' : 'LONG BALLS THEIR CENTRE BACKS CLEAR'); }
  if (rec.counter > 0) { const e = clamp(edge(own.counter - his.line) * 0.7 + 0.25 * (R.block - 2), -1, 1) * Math.min(1, rec.counter / 2); add(PLAN.counter * e, 0, e > 0 ? 'SPACE FOR YOUR COUNTERS' : 'NO SPACE FOR YOUR COUNTERS'); }
  // the men in their roles, against the usual ones of the formation
  const O = T.tacRt.dutyOrder, d0 = dutiesFor(T, form, null), du = (k) => (duty?.[k] == null || duty[k] === 255 ? d0[k] : duty[k]);
  const fit = (q) => mean(xi.map((p, k) => roleSuitability(p, O[q(k)], T))), e = clamp((fit(du) - fit((k) => d0[k])) / 6, -1, 1);
  add(PLAN.roles * e, -PLAN.roles * e * 0.5, e > 0 ? 'ROLES THAT SUIT YOUR PLAYERS' : 'ROLES THAT DO NOT SUIT YOUR PLAYERS');
  // what the drawing leaves open, and the legs it asks for
  if (hasSpots(zones)) {
    const bad = zoneAdvice({ slots: F.slots, get: (k, ph) => zoneOrAuto(T, F.slots, zones, k, ph), drawn: (k) => !!(getZone(zones, k, ATT) || getZone(zones, k, DEF)), endurance: (k) => num(xi[k], 'endurance'), speed: (k) => num(xi[k], 'speed'), name: (k) => String(xi[k].shortAscii || xi[k].short || xi[k].name || '').toUpperCase() }).filter((q) => q.lv === 2);
    const tired = bad.filter((q) => q.k >= 1), open = bad.filter((q) => !(q.k >= 1));
    if (open.length) add(-0.2 * PLAN.hole, Math.min(2, open.length) * PLAN.hole, open[0].s);
    if (tired.length) add(-PLAN.legs, PLAN.legs, 'TOO MUCH RUNNING FOR THEIR STAMINA');
  }
  // set plays: heads in the box against theirs, men left behind
  const heads = (l) => l.map((p) => num(p, 'heading')).sort((p, q) => q - p).slice(0, 4), hisAir = mean(heads(opp.players.filter((p) => p.starter)));
  for (const kind of [0, 2]) if (hasSet(zones, kind)) {
    const men = []; let stay = 0; for (let k = 1; k < SLOTS; k++) { const v = getSet(zones, kind, k); if (v && v.job !== 1 && v.d <= 18) men.push(xi[k]); if (v && v.d >= 40) stay++; }
    const g = clamp(edge(mean(heads(men)) - hisAir) + (men.length - 4) * 0.25, -1, 1);
    add(PLAN.set * g, stay < 1 ? PLAN.set : (2 - stay) * PLAN.set * 0.4, g > 0 ? 'YOUR SET PLAYS: STRONG IN THE AIR' : 'YOUR SET PLAYS BRING LITTLE');
  }
  for (const kind of [1, 3]) if (hasSet(zones, kind)) {
    let box = 0; for (let k = 1; k < SLOTS; k++) { const v = getSet(zones, kind, k); if (v && v.d <= 18) box++; }
    add(0, clamp((8 - box) * 0.3, -0.5, 1) * PLAN.set, box < 6 ? 'FEW MEN DEFEND THEIR SET PLAYS' : '');
  }
  why.sort((p, q) => q.big - p.big);
  const lim = (x) => Math.round(1000 * exp(clamp(x, -PLAN.max, PLAN.max))) / 1000;
  return { f: lim(f), a: lim(a), why: why.map(({ s, v }) => ({ s, v: v > 0 ? 1 : v < 0 ? -1 : 0 })) };
}
