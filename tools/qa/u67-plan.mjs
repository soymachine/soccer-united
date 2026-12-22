#!/usr/bin/env node
// u67-plan.mjs — the plan factors of a simulated match (manager/plan.js) against the real engine.
//   node tools/qa/u67-plan.mjs --presets 0,1,6 [--matches 40] [--seed0 1]
// CPU v CPU, one side with the preset (its formation and roles), the other with its automatic tactic: goals, and shots as
// the steadier measure; and the mean factors planOf gives for the same pairs.
import { loadAll, runFunMatch, pairFor } from './fun.mjs';
import { makeTacRec, dutiesFor, defaultLineup } from '../../src/game/tactics.js';
import { planOf } from '../../src/game/manager/plan.js';
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const { T, teams } = loadAll(), N = +arg('matches', 40), seed0 = +arg('seed0', 1);
const byCode = (c) => (typeof c === 'number' ? teams.teams[c] : teams.teams.find((t) => t.code === c));
for (const pi of arg('presets', '0').split(',').map(Number)) {
  const P = T.tactics.presets[pi]; let gf = 0, ga = 0, sf = 0, sa = 0, f = 0, a = 0; const why = {};
  for (let m = 0; m < N; m++) {
    const [home, away] = pairFor(teams, m), side = m & 1, me = byCode(side ? away : home), op = byCode(side ? home : away);
    const form = P.formation || me.formation, rec = makeTacRec(T, pi), duty = dutiesFor(T, form, P.duties), lineup = defaultLineup(me, form, T, { bySuitability: form !== me.formation });
    const put = (v) => (side ? [null, v] : [v, null]);
    const r = runFunMatch(T, teams, { seed: seed0 + m, home, away, halfLength_s: 90, tactics: put(rec), duties: put(duty), formations: side ? [byCode(home).formation, form] : [form, byCode(away).formation], lineups: put(lineup), cpuPlan: false });
    gf += r.score[side]; ga += r.score[1 - side]; sf += r.shots[side]; sa += r.shots[1 - side];
    const p = planOf(T, { team: me, opp: op, form, rec, duty, lineup }); f += p.f; a += p.a; for (const w of p.why.slice(0, 2)) why[w.s] = (why[w.s] || 0) + 1;
  }
  console.log(`${P.id.padEnd(14)} engine: goals ${gf}-${ga}, shots ${(sf / N).toFixed(2)}-${(sa / N).toFixed(2)}   plan: ${(f / N).toFixed(2)} / ${(a / N).toFixed(2)}   ${Object.entries(why).sort((x, y) => y[1] - x[1]).slice(0, 2).map((x) => x.join(' ')).join(' | ')}`);
}
