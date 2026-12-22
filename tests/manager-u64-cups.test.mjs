// U64: cups.js and jobs.js — draws, knockouts, the calendar, honours, offers, a new job after a sacking.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as S from '../src/game/manager/season.js';
import * as K from '../src/game/manager/cups.js';
import * as J from '../src/game/manager/jobs.js';
import { contractStatus } from '../src/game/manager/contracts.js';
import * as P from '../src/game/manager/press.js';
import { careerWorld } from '../src/game/manager/people.js';

const rd = (f) => JSON.parse(fs.readFileSync(new URL(`../data/manager/1990/${f}`, import.meta.url)));
const D = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const start = (clubId, seed = 7) => { const c = S.createCareer(careerWorld(D, null), { clubId, seed }); return { c, w: S.prepareCareer(c, D) }; };
const season = (c, w, hold = true) => { let n = 0; while (!c.finished && n++ < 90) { S.simulateUserMatch(c, w); if (hold) c.board.conf = 80; } return n; };

test('32 clubs of the country and 16 of Europe, no club twice; all rounds are played and one club wins', () => {
  const { c, w } = start('esp-barcelona'); const [nat, eur] = c.cups.list;
  assert.equal(nat.rounds[0].length, 16); assert.equal(eur.rounds[0].length, 8); assert.equal(eur.k, 'one');
  for (const cup of c.cups.list) { const ids = cup.rounds[0].flatMap((t) => [t.h, t.a]); assert.equal(new Set(ids).size, ids.length); }
  assert.ok(nat.rounds[0].every((t) => w.clubById.get(t.h).country === 'ESP'));
  const R = c.leagues.find((l) => l.id === c.user.league).rounds.length; season(c, w);
  assert.equal(c.md, R, 'cup ties are not matchdays');
  for (const cup of c.cups.list) {
    assert.equal(cup.rounds.length, cup.at.length); assert.ok(cup.win);
    cup.rounds.forEach((ts, r) => { for (const t of ts) { assert.ok(t.r); assert.ok(t.r.s[0] !== t.r.s[1] || t.r.p[0] !== t.r.p[1]); } if (r) assert.deepEqual(ts.flatMap((t) => [t.h, t.a]).sort(), cup.rounds[r - 1].map(K.cupWinner).sort()); });
  }
});

test('a played tie: penalties decide, a level result without them still gets a winner; money and league untouched', () => {
  for (const pens of [[5, 4], null]) {
    const { c, w } = start('eng-liverpool'); let f; while (!(f = S.nextUserFixture(c)).cup) S.simulateUserMatch(c, w);
    assert.ok(f.knockout && f.title.includes('CUP')); const md = c.md, bal = c.fin.bal, pts = JSON.stringify(S.leagueTable(c, w, c.user.league));
    S.recordUserResult(c, w, { score: [1, 1], pens, scorers: [] });
    const t = c.cups.list.find((x) => x.k === f.cup).rounds[f.cr][f.k]; assert.ok(t.r.p && t.r.p[0] !== t.r.p[1]); if (pens) assert.deepEqual(t.r.p, pens);
    assert.equal(c.md, md); assert.ok(c.fin.bal > bal); assert.equal(JSON.stringify(S.leagueTable(c, w, c.user.league)), pts);
  }
});

test('next season: Europe by the final table; honours last; save and load play on the same', () => {
  let { c, w } = start('ita-milano'); season(c, w); const top = S.leagueTable(c, w, 'ita1').slice(0, 3).map((r) => r.club); c.cups.honours = [{ y: 1990, t: 'X' }];
  const r = S.advanceSeason(c, w, D); c = r.career; w = r.world;
  const eur = c.cups.list[1], ids = eur.rounds[0].flatMap((t) => [t.h, t.a]);
  if (eur.k === 'one') for (const id of top) assert.ok(ids.includes(id));
  assert.equal(c.cups.honours.at(-1).t, 'X');
  const c2 = S.loadCareer(S.serializeCareer(c)), w2 = S.prepareCareer(c2, D);
  for (let i = 0; i < 12; i++) { S.simulateUserMatch(c, w); S.simulateUserMatch(c2, w2); }
  assert.equal(S.serializeCareer(c2), S.serializeCareer(c));
});

test('offers: none while playing; the size fits the name; sacked = smaller clubs, and the career goes on there', () => {
  const { c, w } = start('eng-coventry'); assert.deepEqual(J.jobOffers(c, w), []);
  for (let i = 0; i < 5; i++) S.simulateUserMatch(c, w);
  while (S.nextUserFixture(c).cup) S.simulateUserMatch(c, w);
  c.board.conf = 0; c.fin.bal = -1e8; c.biz.red = 40; S.simulateUserMatch(c, w); assert.ok(S.isSacked(c)); assert.ok(c.finished);
  assert.equal(S.nextUserFixture(c), null); assert.equal(S.advanceSeason(c, w, D), null);
  const off = J.jobOffers(c, w); assert.ok(off.length >= 2); assert.deepEqual(J.jobOffers(c, w), off);
  assert.equal(S.advanceSeason(c, w, D, { job: 'esp-barcelona' }), null, 'only a real offer');
  const r = S.advanceSeason(c, w, D, { job: off[0].club }), n = r.career;
  assert.equal(n.user.club, off[0].club); assert.ok(!S.isSacked(n)); assert.ok(n.fin.bal > 0); assert.ok(n.biz && n.club && n.scout && n.cups);
  assert.ok(r.world.squadOf(n.user.club).length >= 16); assert.ok(r.world.reservesOf(n.user.club).length > 0);
  assert.equal(n.history.at(-1).club, 'eng-coventry'); assert.ok(n.mgr.rep >= 1 && n.mgr.rep <= 10);
  season(n, r.world); assert.ok(n.finished);
  assert.ok(S.advanceSeason(n, r.world, D));
});

test('a save from before the cups: none in mid-season, all from the next one', () => {
  const { c, w } = start('eng-liverpool'); S.simulateUserMatch(c, w); delete c.cups;
  S.prepareCareer(c, D); assert.equal(c.cups, undefined); season(c, w);
  assert.equal(S.advanceSeason(c, w, D).career.cups.list.length, 2);
});

test('press: asks now and then, never two questions within five matchdays; an answer moves mood and board; silence costs nothing', () => {
  const { c, w } = start('eng-coventry', 3), asked = [];
  while (!c.finished) {
    S.simulateUserMatch(c, w); c.board.conf = 60;
    if (c.press.q?.md === c.md && asked.at(-1) !== c.md) {
      asked.push(c.md); const id = w.squadOf('eng-coventry')[0].id, m = c.club.mor[id] ?? 60, a = P.TOPICS[c.press.q.t].ans[0];
      if (asked.length % 2) { assert.ok(P.answerPress(c, w, 0)); assert.equal(c.board.conf, 60 + a.conf); assert.ok(a.mood > 0 ? c.club.mor[id] >= m : c.club.mor[id] <= m); } else { P.answerPress(c, w, -1); assert.equal(c.board.conf, 60); }
      assert.equal(c.press.q, null); assert.equal(P.answerPress(c, w, 0), false);
    }
  }
  assert.ok(asked.length >= 2 && asked.length <= 7, String(asked)); asked.forEach((x, i) => { if (i) assert.ok(x - asked[i - 1] >= P.PRESS.every); });
});

test('mood in the contract talks and the crowd at home: neutral without them, both small and in the right direction', () => {
  const { c, w } = start('esp-barcelona'), p = w.squadOf('esp-barcelona')[0], ask = (m) => { c.club.mor[p.id] = m; return contractStatus(c, w, p.id).demand; };
  const n = ask(60); assert.ok(ask(0) > n && ask(0) <= 1.16 * n); assert.ok(ask(100) < n && ask(100) >= 0.93 * n);
  const f = S.nextUserFixture(c), home = { ...f, home: 'esp-barcelona', away: f.home === 'esp-barcelona' ? f.away : f.home };
  c.biz.ticket = 0; const lo = S.crowdLift(c, w, home); c.biz.ticket = 2; const hi = S.crowdLift(c, w, home);
  assert.ok(lo >= hi && Math.abs(lo) <= 0.1 && Math.abs(hi) <= 0.1); assert.equal(S.crowdLift(c, w, { ...home, home: 'x' }), 0);
});
