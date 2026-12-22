// U62: scouts.js — knowledge, estimates, jobs, reports, boys.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as S from '../src/game/manager/season.js';
import * as X from '../src/game/manager/scouts.js';
import { searchPlayers } from '../src/game/manager/market.js';
import { careerWorld } from '../src/game/manager/people.js';

const rd = (f) => JSON.parse(fs.readFileSync(new URL(`../data/manager/1990/${f}`, import.meta.url)));
const D = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const start = (clubId = 'eng-coventry', seed = 7) => { const c = S.createCareer(careerWorld(D, null), { clubId, seed }); return { c, w: S.prepareCareer(c, D) }; };
const step = (c, w) => { S.simulateUserMatch(c, w); while (S.nextUserFixture(c)?.cup) S.simulateUserMatch(c, w); };   // U64: a matchday, then the cup ties due
const play = (c, w, n) => { for (let i = 0; i < n && !c.finished; i++) { step(c, w); c.board.conf = 80; } };

test('own players exact, own league overall exact, the rest estimates that never leave the range', () => {
  const { c, w } = start(); const n = [0, 0, 0, 0];
  for (const p of w.playerById.values()) {
    const s = X.seenOf(c, w, p); n[s.k]++;
    if (p.club === c.user.club) assert.equal(s.k, 3);
    if (s.k >= 2) assert.ok(Math.abs(s.ovr - p.ovr) < 0.051);
    else { assert.ok(Math.round(p.ovr) >= s.lo && Math.round(p.ovr) <= s.hi, `${p.id} ${p.ovr} ${s.lo}-${s.hi}`); assert.match(s.text, /\?$/); }
    if (s.k === 0) assert.equal(s.pot, null);
    assert.deepEqual(X.seenOf(c, w, p), s);
  }
  assert.ok(n[0] > 1000 && n[2] > 300);
  // a search sorts and filters by what is seen, not by the truth
  const r = searchPlayers(c, w, { league: 'ger2', ovrMin: 6, per: 400 }).rows;
  assert.ok(r.length && r.every((x) => x.ovr >= 6)); assert.ok(r.some((x) => w.playerById.get(x.id).ovr < 6));
});

test('jobs: a league report names three men known exactly; watching one player, then back to work', () => {
  const { c, w } = start(); X.setJob(c, 0, { t: 'league', id: 'ita1', pos: 'DF', age: 1 });
  play(c, w, c.scout.staff[0].left);
  const r = c.scout.reports[0]; assert.equal(r.where, 'ita1'); assert.ok(r.ids.length >= 1 && r.ids.length <= 3);
  for (const id of r.ids) { const p = w.playerById.get(id); assert.equal(p.pos, 'DF'); assert.equal(X.knowOf(c, w, p), 3); }
  const id = w.squadOf('ita-napoli')[5]?.id ?? w.squadOf(c.leagues.find((l) => l.id === 'ita1').clubs[0])[5].id;
  assert.ok(X.watchPlayer(c, id).ok); assert.equal(X.watchPlayer(c, id).reason, 'already');
  play(c, w, c.scout.staff[0].left);
  assert.equal(X.knowOf(c, w, w.playerById.get(id)), 3); assert.equal(c.scout.staff[0].job.t, 'league');
});

test('hire, pay, dismiss; boys join the reserves', () => {
  const { c, w } = start('eng-liverpool'); assert.ok(X.hireScout(c, 0).ok); assert.ok(X.hireScout(c, 0).ok); assert.equal(X.hireScout(c, 0).ok, false);
  X.setJob(c, 1, { t: 'youth' }); play(c, w, 10);
  assert.ok(c.fin.season.staff < 0); assert.ok(c.scout.boys.length >= 1);
  const n = w.reservesOf(c.user.club).length, bal = c.fin.bal, fee = c.scout.boys[0].fee, r = S.signUserBoy(c, w, 0);
  assert.ok(r.ok); assert.equal(w.reservesOf(c.user.club).length, n + 1); assert.equal(c.fin.bal, bal - fee);
  assert.ok(X.fireScout(c, 0).ok); assert.equal(c.scout.staff.length, 2);
});

test('next season forgets a little; save and load play on the same', () => {
  let { c, w } = start(); play(c, w, 60);
  const k0 = Object.entries(c.scout.known).filter(([, k]) => k === 3);
  assert.ok(k0.length); const r = S.advanceSeason(c, w, D); c = r.career; w = r.world;
  assert.ok(k0.some(([id]) => c.scout.known[id] === 2)); assert.ok(c.scout.staff.length === 1 && c.scout.staff[0].left > 0);
  const c2 = S.loadCareer(S.serializeCareer(c)), w2 = S.prepareCareer(c2, D);
  play(c, w, 9); play(c2, w2, 9);
  assert.equal(S.serializeCareer(c2), S.serializeCareer(c));
  assert.ok(S.serializeCareer(c).length < 250000);
});
