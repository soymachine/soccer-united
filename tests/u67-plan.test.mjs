// U67 (D-U67-3): the user's saved tactic in simulated manager matches (manager/plan.js, quicksim.withPlan).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadData, ROOT } from './helpers/sim-harness.mjs';
import * as TM from '../src/game/tactics.js';
import * as Z from '../src/game/zones.js';
import { applySet } from '../src/game/setplays.js';
import { planOf } from '../src/game/manager/plan.js';
import { withPlan, expected, simMatch, QS, strengthOf, leagueNorm } from '../src/game/manager/quicksim.js';
import * as S from '../src/game/manager/season.js';
import { careerWorld } from '../src/game/manager/people.js';
import { planLines } from '../src/game/view/mgr-ui/hub.js';

const { T, teams } = loadData();
if (!T.tacRt) TM.attachTactics(T, JSON.parse(fs.readFileSync(`${ROOT}/data/tactics.json`, 'utf8')));
const idx = (id) => T.tactics.presets.findIndex((p) => p.id === id), by = (c) => teams.teams.find((t) => t.code === c);
const plan = (me, op, preset, o = {}) => { const P = T.tactics.presets[idx(preset)], form = o.form || P.formation || me.formation; return planOf(T, { team: me, opp: op, form, rec: { ...TM.makeTacRec(T, idx(preset)), ...o.rec }, duty: TM.dutiesFor(T, form, P.duties), zones: o.zones || null, lineup: TM.defaultLineup(me, form, T, {}) }); };

test('a balanced tactic is neutral, every plan is bounded, says why, and gives nothing for free', () => {
  const some = teams.teams.slice(0, 24), sum = {};
  for (const me of some) for (const op of some.slice(0, 8)) {
    if (me === op) continue;
    const n = plan(me, op, 'equilibrado', { form: me.formation }); assert.deepEqual([n.f, n.a, n.why.length], [1, 1, 0]);
    for (const P of T.tactics.presets) { const p = plan(me, op, P.id), q = sum[P.id] || (sum[P.id] = [0, 0, 0]); assert.ok(p.f > 0.79 && p.f < 1.26 && p.a > 0.79 && p.a < 1.26); q[0] += p.f; q[1] += p.a; q[2]++; assert.ok(p.why.every((w) => w.s === w.s.toUpperCase())); if (Math.abs(p.f - 1) + Math.abs(p.a - 1) > 0.06) assert.ok(p.why.length, P.id); }
  }
  const m = (id) => [sum[id][0] / sum[id][2], sum[id][1] / sum[id][2]];
  for (const id of Object.keys(sum)) assert.ok(Math.abs(m(id)[0] - m(id)[1]) < 0.07, `${id} is a free lunch: ${m(id)}`);
  assert.ok(m('ataque-total')[0] > 1.02 && m('ataque-total')[1] > 1.05); assert.ok(m('bloque-bajo')[0] < 0.96 && m('bloque-bajo')[1] < 0.96);
});

test('the men and the rival decide: a high line suits quick centre backs, a hole in the drawing costs goals', () => {
  const me = by('GER'), op = by('BRA'), sp = (v) => ({ ...me, players: me.players.map((p) => (p.pos === 'DF' ? { ...p, speed: v } : p)) }), rec = { block: 4, line: 4 };
  assert.ok(plan(sp(9), op, 'equilibrado', { rec }).a < plan(sp(3), op, 'equilibrado', { rec }).a - 0.02);
  const form = '4-3-3', z = Z.applyShape(T, T.formations[form].slots, Z.emptyZones(), Z.ATT, 0), bad = z.slice();
  for (let k = 1; k < 11; k++) { const v = Z.getZone(bad, k, 0); Z.setZone(bad, k, 0, { ...v, d: Math.max(60, v.d) }); }
  const ok = plan(me, op, 'equilibrado', { form, zones: z }), ko = plan(me, op, 'equilibrado', { form, zones: bad });
  assert.ok(ko.a > ok.a + 0.03, `${ko.a} ${ok.a}`); assert.ok(ko.why.some((w) => w.v < 0 && /BACK/.test(w.s)));
  const at = (k, a) => me.players.filter((p) => p.starter)[k]?.[a] ?? 5, s = Z.emptyZones(); for (let k = 0; k < 4; k++) applySet(s, k, 0, at);
  const sp2 = plan(me, op, 'equilibrado', { zones: s }); assert.ok(Math.abs(sp2.f - 1) < 0.06 && Math.abs(sp2.a - 1) < 0.06);
  assert.equal(planOf(T, { team: me, opp: op, form, rec: TM.makeTacRec(T, 0), duty: null, lineup: [1, 2, 3] }), null);
});

test('quicksim: no plan = the old numbers; a plan moves both goals and never leaves its limits', () => {
  assert.equal(withPlan('ATT', null), 'ATT'); assert.deepEqual(withPlan('BAL', { f: 9, a: 0.1 }), [1.3, 0.75]); assert.equal(withPlan('BAL', { f: NaN, a: 1 }), 'BAL');
  const a = strengthOf(by('GER')), b = strengthOf(by('BRA')), n = leagueNorm([a, b]);
  assert.deepEqual(expected(a, b, n, 'BAL', 'DEF'), expected(a, b, n, QS.tac.BAL.slice(), 'DEF'));
  const [h, g] = expected(a, b, n, withPlan('BAL', { f: 1.1, a: 0.9 })), [h0, g0] = expected(a, b, n);
  assert.ok(Math.abs(h / h0 - 1.1) < 1e-6 && Math.abs(g / g0 - 0.9) < 1e-6);
  assert.deepEqual(simMatch('x', a, b, n, 'BAL'), simMatch('x', a, b, n, withPlan('BAL', { f: 1, a: 1 })));
});

test('a season: the plan reaches league and cup matches, the reason is kept, without one nothing changes', () => {
  const rd = (f) => JSON.parse(fs.readFileSync(`${ROOT}/data/manager/1990/${f}`, 'utf8')), D = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
  const run = (plan) => {
    const c = S.createCareer(careerWorld(D, null), { clubId: 'esp-barcelona', seed: 5 }), w = S.prepareCareer(c, D); let gf = 0, ga = 0, cups = 0, kept = 0;
    while (!c.finished) {
      const f = S.nextUserFixture(c); if (f.cup) cups++;
      S.simulateUserMatch(c, w, { market: false, ...(plan === undefined ? {} : { plan }) }); c.board.conf = 80;
      if (c.last?.plan) kept++;
      const us = f.home === c.user.club ? 0 : 1; gf += c.last.s[us]; ga += c.last.s[1 - us];
    }
    return { gf, ga, cups, kept };
  };
  const no = run(undefined), nul = run(null), up = run({ f: 1.25, a: 0.8, why: [{ s: 'X', v: 1 }] }), down = run({ f: 0.8, a: 1.25, why: [] });
  assert.deepEqual(no, nul); assert.equal(no.kept, 0); assert.ok(up.kept > 38 && up.cups > 0, JSON.stringify(up));
  assert.ok(up.gf - up.ga > down.gf - down.ga + 15, JSON.stringify([up, down]));
});

test('the tip lines', () => {
  assert.match(planLines(null)[0].s, /NO TACTIC/);
  const l = planLines({ f: 1.08, a: 0.97, why: [{ s: 'X', v: 1 }] }); assert.equal(l[0].s, 'YOUR TACTIC: GOALS +8%, CONCEDED -3%'); assert.equal(l[1].s, 'X');
});
