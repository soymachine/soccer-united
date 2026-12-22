// tests/u77.test.mjs — U77: rivals, the club's memory, national teams (manager/rivals.js, history.js, nations.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { indexWorld } from '../src/game/manager/squad.js';
import * as S from '../src/game/manager/season.js';
import * as H from '../src/game/manager/history.js';
import * as N from '../src/game/manager/nations.js';
import { PAIRS, derbyOf, rivalsOf } from '../src/game/manager/rivals.js';
import { serializeCareer, loadCareer } from '../src/game/manager/season.js';

const r = (f) => JSON.parse(fs.readFileSync(new URL(`../data/manager/1990/${f}`, import.meta.url)));
const data = { leagues: r('leagues.json'), clubs: r('clubs.json'), players: r('players.json') };
function career(clubId, seed = 5) { const c = S.createCareer(indexWorld(data), { clubId, seed }), w = S.prepareCareer(c, data); return { c, w }; }
const season = (c, w, each = null) => { while (!c.finished && !S.isSacked(c)) { S.simulateUserMatch(c, w); each?.(); } };

test('rivals: every club of the table exists, pairs are symmetric and of one country', () => {
  const ids = new Set(data.clubs.clubs.map((x) => x.id));
  for (const k of PAIRS.keys()) { const [a, b] = k.split('|'); assert.ok(ids.has(a) && ids.has(b), k); assert.equal(a.slice(0, 3), b.slice(0, 3)); assert.equal(derbyOf(a, b), derbyOf(b, a)); assert.ok(rivalsOf(a).includes(b) && rivalsOf(b).includes(a)); }
  assert.equal(derbyOf('eng-liverpool', 'eng-everton'), 'MERSEYSIDE DERBY');
  assert.equal(derbyOf('eng-liverpool', 'esp-madrid'), null);
});

test('memory: counts every match, keeps the records, survives a save and the next season', () => {
  const { c, w } = career('eng-liverpool');
  const before = H.allTime(c, 'goals')[0].goals;
  assert.ok(before > 50 && H.allTime(c, 'games').length >= 8);
  season(c, w);
  const h = c.hist, played = h.mg[0];
  assert.equal(h.mg[1] + h.mg[2] + h.mg[3], played);
  assert.ok(played >= S.userFixtures(c).length);
  const ev = h.d['eng-everton']; assert.ok(ev[0] + ev[1] + ev[2] >= 2);
  let best = -9; for (const f of S.userFixtures(c)) best = Math.max(best, f.res.s[f.userSide] - f.res.s[1 - f.userSide]);
  assert.ok(h.rec.win[0] - h.rec.win[1] >= best);
  assert.ok(h.rec.at[0] > 10000 && h.rec.season[1] > 5);
  const goals = Object.values(h.p).reduce((t, e) => t + e[1], 0);
  assert.ok(goals > 0);
  const c2 = loadCareer(serializeCareer(c)); assert.deepEqual(c2.hist, h); assert.deepEqual(c2.nat, JSON.parse(JSON.stringify(c.nat)));
  const a = S.advanceSeason(c, w, data); assert.deepEqual(a.career.hist.mg, h.mg); assert.ok(JSON.stringify(a.career.hist).length < 6000);
});

test('memory: a new scorer record and a milestone are announced once', () => {
  const { c, w } = career('eng-liverpool'), top = H.allTime(c, 'goals')[0], p = w.squadOf('eng-liverpool').find((x) => x.pos === 'FW'), e = c.hist.p[p.id];
  e[0] = 99; e[1] = top.goals;
  const f = S.nextUserFixture(c), res = { s: f.userSide ? [0, 1] : [1, 0], g: [[f.userSide, p.id, 10]] };
  const news = H.historyAfterMatch(c, w, f, res, [p.id]);
  assert.ok(news.some((t) => /ALL-TIME TOP SCORER/.test(t)) && news.some((t) => /100 MATCHES/.test(t)), news.join('; '));
  assert.equal(H.allTime(c, 'goals')[0].id, p.id);
  assert.ok(!H.historyAfterMatch(c, w, f, res, [p.id]).some((t) => /TOP SCORER/.test(t)));
});

test('derby: the board and the dressing room feel it, the ground fills up', async () => {
  const { homeGate } = await import('../src/game/manager/business.js');
  const { c, w } = career('eng-everton'), f = S.userFixtures(c).find((x) => x.home === 'eng-everton' && x.away === 'eng-liverpool');
  const g = homeGate(c, w, f), n = homeGate(c, w, { ...f, away: 'eng-london' });
  assert.ok(g.att >= n.att && g.att <= g.cap);
});

test('nations: full squads for all, the coach picks, the same men for the same season', () => {
  const { c, w } = career('eng-liverpool');
  for (const code of Object.keys(N.NATIONS)) {
    const sq = N.natSquad(c, w, code), t = N.natTeam(c, w, code);
    assert.equal(sq.length, N.NAT.squad, code); assert.equal(new Set(sq.map((p) => p.id)).size, N.NAT.squad);
    assert.equal(t.players.filter((p) => p.starter).length, 11); assert.equal(t.players.filter((p) => p.starter && p.pos === 'GK').length, 1);
  }
  c.nat.team = 'ENG';
  const pool = N.natPool(c, w, 'ENG'), sq = N.natSquad(c, w, 'ENG'), p = pool.find((x) => x.pos === 'MF' && !sq.includes(x)), out = N.natCall(c, w, p.id);
  const now = N.natSquad(c, w, 'ENG');
  assert.ok(now.includes(p) && !now.includes(out) && now.length === N.NAT.squad && out.pos === 'MF');
  assert.equal(N.natCall(c, w, p.id), null);
});

test('nations: an offer before the tournament, the user plays his matches, a winner comes out; left out = simulated', () => {
  let { c, w } = career('eng-liverpool');
  season(c, w); ({ career: c, world: w } = S.advanceSeason(c, w, data));
  let offer = null; season(c, w, () => { if (c.nat.offer && !offer) { offer = c.nat.offer.code; N.answerOffer(c, true); } });
  assert.ok(offer && c.nat.team === offer);
  const copy = structuredClone(c);
  const cup = c.nat.cup; assert.equal(cup.k, 'euro'); assert.ok(!cup.win && cup.groups.flat().includes(offer) && cup.groups.flat().length === 8);
  let n = 0; for (let f = N.natFixture(c); f; f = N.natFixture(c)) { assert.ok(f.userSide ? f.awayCode === offer : f.homeCode === offer); assert.ok(N.simulateNat(c, w)); n++; }
  assert.ok(n >= 3 && n <= 5 && cup.win && c.nat.log[0].me === offer && c.nat.log[0].win === cup.win);
  for (const ts of cup.rounds) for (const t of ts) assert.ok(t.r);
  // the same season without playing them
  const w2 = S.worldFor(copy, data), a = S.advanceSeason(copy, w2, data);
  assert.equal(a.career.nat.log.length, 1); assert.equal(a.career.nat.cup, null);
});

test('nations: a match on the pitch is recorded with penalties in the knock-out', () => {
  const { c, w } = career('eng-liverpool');
  c.year = 1993; c.nat.team = 'ENG'; season(c, w);
  const cup = c.nat.cup; assert.equal(cup.k, 'world'); assert.equal(cup.groups.length, 4);
  for (let i = 0; i < 3; i++) { const f = N.natFixture(c); N.recordNat(c, w, { score: f.userSide ? [0, 5] : [5, 0] }); }
  const f = N.natFixture(c); assert.ok(f.knockout && /QUARTER/.test(f.title));
  N.recordNat(c, w, { score: [1, 1], pens: f.userSide ? [2, 4] : [4, 2] });
  assert.ok(/SEMI/.test(N.natFixture(c).title));
});

test('an old save without history or nations opens and gets them', () => {
  const { c } = career('esp-madrid'); delete c.hist; delete c.nat;
  const c2 = loadCareer(serializeCareer(c)); S.prepareCareer(c2, data);
  assert.equal(c2.hist.club, 'esp-madrid'); assert.ok(c2.nat && !c2.nat.team);
});
