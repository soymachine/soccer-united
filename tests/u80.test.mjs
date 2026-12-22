// tests/u80.test.mjs — U80: the season's awards (manager/awards.js), achievements (feats.js), the goals kept (replay.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { indexWorld } from '../src/game/manager/squad.js';
import * as S from '../src/game/manager/season.js';
import { seasonAwards, minePart } from '../src/game/manager/awards.js';
import { FEATS, earn, loadFeats, createMatchFeats, practiceFeats, careerFeats } from '../src/game/feats.js';

const r = (f) => JSON.parse(fs.readFileSync(new URL(`../data/manager/1990/${f}`, import.meta.url)));
const data = { leagues: r('leagues.json'), clubs: r('clubs.json'), players: r('players.json') };
const store = () => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };
function season(clubId, seed) {
  const c = S.createCareer(indexWorld(data), { clubId, seed }), w = S.prepareCareer(c, data);
  while (!c.finished && !S.isSacked(c)) S.simulateUserMatch(c, w);
  return { c, w };
}
const { c, w } = season('eng-liverpool', 3);

test('the awards: golden boot = top scorer, a 4-4-2, the young one is young, the same again', () => {
  const A = c.awards, table = S.leagueTable(c, w, c.user.league), sc = S.topScorers(c, w, c.user.league, 60);
  assert.equal(A.boot.id, sc[0].id); assert.equal(A.boot.goals, sc[0].goals);
  assert.deepEqual(A.xi.map((m) => m.pos), ['GK', ...Array(4).fill('DF'), ...Array(4).fill('MF'), 'FW', 'FW']);
  assert.equal(new Set(A.xi.map((m) => m.id)).size, 11);
  assert.ok(A.young.age <= 21);
  const clubs = new Set(table.map((x) => x.club));
  assert.ok(A.xi.every((m) => clubs.has(m.club) && m.mark >= 1 && m.mark <= 10));
  assert.ok(new Set(A.xi.map((m) => m.club)).size >= 2, 'not one club only');
  const B = seasonAwards(c, w, table, sc), C = seasonAwards(c, w, table, sc);
  assert.deepEqual(B, C);
  assert.equal(c.hist.aw.length, 1); assert.equal(c.hist.aw[0][5], minePart(c));
});
test('the next season starts with the awards in the past, and the career still saves', () => {
  const k = S.advanceSeason(JSON.parse(JSON.stringify(c)), w, data).career;
  assert.ok(k.hist.aw.length === 1 && !k.finished);
  assert.ok(!careerFeats(k, w).includes('mgr'));
});
test('achievements are earned once and survive a broken store', () => {
  const s = store();
  assert.deepEqual(earn(['win', 'hat', 'nope'], s), ['win', 'hat']);
  assert.deepEqual(earn(['win', 'gold'], s), ['gold']);
  assert.deepEqual(Object.keys(loadFeats(s)).sort(), ['gold', 'hat', 'win']);
  assert.deepEqual(loadFeats({ getItem: () => '{oops' }), {});
  assert.equal(new Set(FEATS.map((f) => f[0])).size, FEATS.length);
  assert.deepEqual(practiceFeats([3, 1, 0, 2]), ['gold']); assert.deepEqual(practiceFeats([3, 3, 3, 3]), ['gold', 'golds']);
});
test('a match: comeback, hat-trick, late winner, straight from a free kick', () => {
  const st = { score: [0, 0], phase: 'play', players: Array.from({ length: 22 }, (_, i) => ({ num: i % 11 + 1, team: i < 11 ? 0 : 1, sentOff: i === 4 })) };
  const f = createMatchFeats({ team: 0, level: 'hard' });
  const goal = (team, scorer, min, own = 0) => { st.score[team]++; f.update([{ kind: 'goal', team, scorer, own }], st, min); };
  goal(1, 20, 5); goal(1, 20, 9); goal(0, 9, 30); goal(0, 9, 50);
  st.phase = 'freekick'; f.update([], st, 89); f.update([{ kind: 'kick', by: 9 }], st, 89); st.phase = 'play'; goal(0, 9, 90);
  assert.deepEqual(f.done(st, { score: [3, 2], winner: 0 }).sort(), ['back', 'direct', 'hat', 'late', 'ten', 'win']);
  const g = createMatchFeats({ team: 1 });
  assert.deepEqual(g.done(st, { score: [3, 2], winner: 0 }), []);
});
test('the career feats read the season', () => {
  const got = careerFeats(c, w), me = c.summary.user;
  assert.equal(got.includes('league'), !!me.champion);
  assert.equal(got.includes('mgr'), c.awards.mgr.club === c.user.club);
  assert.ok(got.every((id) => FEATS.some((f) => f[0] === id)));
});
