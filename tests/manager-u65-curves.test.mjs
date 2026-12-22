// U65: match ratings (ratings.js) and career curves (manager/curve.js) in a career.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as S from '../src/game/manager/season.js';
import * as V from '../src/game/manager/curve.js';
import * as R from '../src/game/ratings.js';
import { careerWorld, developSeason } from '../src/game/manager/people.js';
import { ATTRS } from '../src/game/manager/names.js';
import { ovrOf } from '../src/game/manager/contracts.js';
import { knowOf } from '../src/game/manager/scouts.js';
import { ageOn } from '../src/game/manager/squad.js';

const rd = (f) => JSON.parse(fs.readFileSync(new URL(`../data/manager/1990/${f}`, import.meta.url)));
const D = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const start = (clubId, seed = 7) => { const c = S.createCareer(careerWorld(D, null), { clubId, seed }); return { c, w: S.prepareCareer(c, D) }; };
const season = (c, w) => { while (!c.finished) { S.simulateUserMatch(c, w); c.board.conf = 80; } };
const T = (o = {}) => ({ ...R.newTally(), ...o });

test('rate: 6 for nothing done, 1..10 with one decimal, every event moves it the right way', () => {
  const at = (o, x) => R.rate(T(o), { pos: 'MF', gf: 1, ga: 1, min: 90, ...x }), base = at({});
  assert.ok(Math.abs(base - 6) <= 0.1);
  for (const k of ['g', 'pg', 'a', 'key', 'on', 'pOk', 'tk', 'cut', 'sv', 'ps', 'sg']) assert.ok(at({ [k]: 3 }) > base, k);
  for (const k of ['off', 'pBad', 'lost', 'fl', 'fp', 'y', 'rd', 'own', 'pm', 'sm']) assert.ok(at({ [k]: 3 }) < base, k);
  assert.ok(at({}, { gf: 2 }) > base && at({}, { ga: 3 }) < base);
  assert.ok(R.rate(T(), { pos: 'GK', gf: 0, ga: 0 }) > R.rate(T(), { pos: 'GK', gf: 0, ga: 2 }), 'a clean sheet');
  assert.ok(R.rate(T({ g: 1 }), { pos: 'DF' }) - R.rate(T(), { pos: 'DF' }) > R.rate(T({ g: 1 }), { pos: 'FW' }) - R.rate(T(), { pos: 'FW' }), 'a defender\'s goal is worth more');
  assert.equal(at({ g: 9 }), 10); assert.equal(at({ own: 4, rd: 1, fp: 2 }), 1);
  assert.equal(at({ g: 1, pOk: 7 }), Math.round(10 * at({ g: 1, pOk: 7 })) / 10);
  assert.ok(Math.abs(at({}, { gf: 0, ga: 4, min: 5 }) - 6) < Math.abs(at({}, { gf: 0, ga: 4 }) - 6), 'a late substitute is not blamed for the defeat');
});

test('the tracker: pass, assist, goal, save, missed penalty, a pass cut out, a red card', () => {
  const players = Array.from({ length: 22 }, (_, i) => ({ id: i, team: i < 11 ? 0 : 1, num: (i % 11) + 1, sentOff: 0 }));
  const st = { tick: 0, phase: 'play', half: 1, players, ball: { owner: -1 } }, t = R.createRatings();
  const go = (owner, ...ev) => { st.tick++; st.ball.owner = owner; t.update(st, ev); };
  const kick = (by, type) => ({ kind: 'kick', by, team: players[by].team, type }), of = (i) => t.tallies.get(players[i].team * 100 + players[i].num).t;
  go(5); go(-1, kick(5, 'pass')); go(9); assert.equal(of(5).pOk, 1);
  go(-1, kick(9, 'shot')); go(-1, { kind: 'goal', team: 0, scorer: 9, own: 0 }); assert.equal(of(9).g, 1); assert.equal(of(5).a, 1); assert.equal(of(5).key, 0, 'an assist is not a key pass too');
  go(16); go(-1, kick(16, 'pass')); go(3); assert.equal(of(3).cut, 1); assert.equal(of(16).pBad, 1);
  go(9); go(-1, kick(9, 'shot')); go(11, { kind: 'save', gk: 11, team: 1, catch: 1 }); assert.equal(of(11).sv, 1); assert.equal(of(9).on, 2);
  go(-1, { kind: 'phase', phase: 'penalty' }); go(-1, kick(9, 'penalty')); go(-1, { kind: 'save', gk: 11, team: 1, catch: 0 }); assert.equal(of(9).pm, 1); assert.equal(of(11).ps, 1); assert.equal(of(11).sv, 1);
  go(-1, { kind: 'phase', phase: 'penalty' }); go(-1, kick(20, 'penalty')); go(-1, { kind: 'goal', team: 1, scorer: 20, own: 0 }); assert.equal(of(20).pg, 1); assert.equal(of(20).pm, 0);
  go(-1, { kind: 'card', player: 4, color: 'red', team: 0 }); assert.equal(of(4).rd, 1);
  go(-1, { kind: 'goal', team: 1, scorer: 2, own: 1 }); assert.equal(of(2).own, 1);
  const rows = t.list((team, num) => (num < 6 ? 'DF' : 'MF')); assert.equal(rows.length, 22); assert.equal(rows[0].pos, 'GK'); assert.ok(rows.every((r) => r.r >= 1 && r.r <= 10)); assert.ok(R.manOf(rows).r === Math.max(...rows.map((r) => r.r)));
});

test('ratings in a career: 22 rows after every match, one man of the match, the season average; the scorers stand out', () => {
  const { c, w } = start('ita-milano'); let n = 0, sum = 0, sc = 0, nsc = 0;
  for (let i = 0; i < 12; i++) {
    const f = S.nextUserFixture(c); S.simulateUserMatch(c, w); const L = c.last;
    assert.equal(L.id, f.id); assert.equal(L.r.length, 22); assert.equal(L.r.filter((x) => x[5]).length, 1);
    for (const x of L.r) { assert.ok(x[2] >= 10 && x[2] <= 100 && Number.isInteger(x[2])); n++; sum += x[2]; if (x[3]) { sc += x[2]; nsc++; } }
  }
  assert.ok(sum / n > 57 && sum / n < 69, `mean ${sum / n}`); assert.ok(sc / nsc > sum / n + 8);
  const played = Object.values(c.rat); assert.equal(played.reduce((s, x) => s + x[0], 0), 12 * 11);
  const c2 = S.loadCareer(S.serializeCareer(c)); assert.deepEqual(c2.rat, c.rat); assert.deepEqual(c2.last, c.last);
  // a match played on the pitch brings its own
  const f = S.nextUserFixture(c), t = S.userTeam(c, w).players.slice(0, 11);
  S.recordUserResult(c, w, { score: [0, 0], scorers: [], ratings: t.map((p, i) => ({ team: f.userSide, num: p.num, pos: p.pos, r: 5 + i / 10, g: 0, a: 0 })) });
  assert.deepEqual(c.last.r.map((x) => x[2]), t.map((_, i) => 50 + i)); assert.deepEqual(c.last.r.map((x) => x[1]), t.map((p) => p.id));
});

test('the curve: through his first record, up to the potential at the peak, flat, then down; three kinds of player', () => {
  const b = { ovr: 5, age: 18, pot: 8.5, pos: 'MF' };
  [0, 1, 2].forEach((ty) => {
    const v = V.curveOf(b, ty); assert.ok(Math.abs(v.at(18) - 5) < 1e-9); assert.ok(Math.abs(v.at(v.pk) - 8.5) < 1e-9);
    for (let a = 18; a < v.pk; a++) assert.ok(v.at(a + 1) > v.at(a)); assert.ok(v.at(v.hold + 1) < v.at(v.hold)); assert.ok(v.at(36) < 8);
  });
  assert.ok(V.curveOf(b, 0).pk < V.curveOf(b, 1).pk && V.curveOf(b, 1).pk < V.curveOf(b, 2).pk);
  const old = V.curveOf({ ovr: 7, age: 33, pot: 7, pos: 'DF' }, 1); assert.ok(Math.abs(old.at(33) - 7) < 1e-9); assert.ok(old.at(28) > 7 && old.at(35) < 7);
  const k = [0, 0, 0]; for (let i = 0; i < 2000; i++) k[V.typeOf(5, `p${i}`)]++; assert.ok(k[0] > 400 && k[1] > 950 && k[2] > 300, String(k));
});

test('a great season beats the curve and lifts the potential; a lost one costs both; age bites less in form', () => {
  const p = { id: 'x', pos: 'MF', potential: 8.5, attrs: ATTRS.map((k) => (k === 'keeping' ? 1 : 6)) }, o0 = ovrOf(p);
  const run = (o, q = p, age = 20) => { let d = 0, pot = 0; for (let i = 0; i < 40; i++) { const r = developSeason(q, age, o.m ?? 1, `s${i}`, { perf: o.perf, type: 1 }); d += ovrOf({ ...q, a10: r.t }) - ovrOf(q); pot += r.pot; } return { d: d / 40, pot: pot / 40 }; };
  const good = run({ perf: 0.8 }), mid = run({ perf: 0 }), bad = run({ perf: -0.8 }), bench = run({ perf: 0, m: 0 });
  assert.ok(good.d > mid.d && mid.d > bad.d && mid.d > bench.d); assert.ok(good.pot > 8.5 && bad.pot < 8.5 && bench.pot < 8.5 - 0.1);
  const vet = { ...p, potential: 6 }; assert.ok(run({ perf: 0.8 }, vet, 33).d > run({ perf: -0.8 }, vet, 33).d); assert.ok(o0 > 5);
  const P = (o) => V.perfOf({ rating: 6.5, games: 30, morale: 60, ...o });
  assert.equal(P({}), 0); assert.ok(P({ rating: 7.6 }) > 0.4 && P({ rating: 5.5 }) < -0.4 && P({ titles: 1 }) > 0 && P({ missed: 8 }) < 0 && P({ morale: 10 }) < 0); assert.equal(V.perfOf({ rating: 9, games: 2 }), 0, 'two games prove nothing');
});

test('in the career: nobody knows a stranger\'s curve, a scout does; the real points are written season by season', () => {
  let { c, w } = start('ita-milano'); const other = [...w.playerById.values()].find((p) => p.club?.startsWith('esp-') && p.ovr < 6 && knowOf(c, w, p) < 2), mine = w.squadOf('ita-milano').find((p) => ageOn(p.birth, 1990) <= 23);
  assert.ok(V.seenCurve(c, w, other, knowOf(c, w, other)).none);
  c.scout.known[other.id] = 2; let v = V.seenCurve(c, w, other, knowOf(c, w, other)); assert.ok(!v.exact && v.hi(30) - v.lo(30) > 0.7);
  c.scout.known[other.id] = 3; v = V.seenCurve(c, w, other, 3); assert.ok(v.exact && v.lo(30) === v.hi(30));
  const cv = V.careerCurve(c, w, mine.id); season(c, w); const r = S.advanceSeason(c, w, D); c = r.career; w = r.world;
  assert.equal(c.log[mine.id].length, 1); assert.equal(c.log[mine.id][0][0], 1990); assert.deepEqual(c.rat ?? {}, {});
  const cv2 = V.careerCurve(c, w, mine.id); for (const a of [20, 25, 30]) assert.ok(Math.abs(cv.at(a) - cv2.at(a)) < 1e-9, 'the curve does not change with the season');
  if (w.playerById.get(mine.id).club === 'ita-milano') assert.equal(V.seenCurve(c, w, w.playerById.get(mine.id), 3).real.length, 2);
  const c2 = S.loadCareer(S.serializeCareer(c)); assert.deepEqual(c2.log, c.log);
});
