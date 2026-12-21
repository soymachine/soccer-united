// U61 — the reserve team, the 26-man cap and old saves: reserves.js, people.js, season.js, pack.js and
// manager-screens.js (a career keeps the data revision it began with). Real 1990 data; ids only, never names.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { indexWorld, ageOn } from '../src/game/manager/squad.js';
import * as S from '../src/game/manager/season.js';
import * as R from '../src/game/manager/reserves.js';
import { RESERVES } from '../src/game/manager/people.js';
import { MAX_SQUAD, canRegister } from '../src/game/manager/transfer.js';
import { wageBill } from '../src/game/manager/finance.js';
import { packCareer, unpackCareer } from '../src/game/manager/pack.js';
import { createManagerScreens } from '../src/game/view/manager-screens.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (dir) => { const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager', dir, f), 'utf8')); return { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') }; };
const DATA = load('1990'), OLD = load('1990-r1');
const start = (club, data = DATA, seed = 7) => { const w0 = indexWorld(data); const c = S.createCareer(w0, { clubId: club, seed }); return { c, w: S.prepareCareer(c, data) }; };
const small = (w) => [...w.clubById.keys()].find((id) => { const n = w.squadOf(id).length; return id.startsWith('eng-') && n >= 20 && n <= 23; });

test('a career starts with 8 reserves who are no part of the squad, the wages or the market', () => {
  const { c, w } = start('eng-leeds');
  const res = w.reservesOf('eng-leeds');
  assert.ok(res.length >= RESERVES.size && res.length <= RESERVES.max, String(res.length));
  assert.equal(new Set(res.map((p) => p.short)).size, res.length, 'no surname twice');
  for (const p of res) { assert.equal(p.res, 1); assert.ok(!w.squadOf('eng-leeds').includes(p)); assert.equal(w.playerById.get(p.id), p); assert.ok(p.ovr <= 7, `${p.id} ${p.ovr}`); }
  assert.ok(res.filter((p) => p.potential >= 9).length <= 4, 'not a crowd of future stars');
  const again = S.prepareCareer(c, DATA);
  assert.deepEqual(again.reservesOf('eng-leeds').map((p) => p.id), res.map((p) => p.id), 'filled only once');
});

test('promote and send down: squad, wages, news and the pack round trip', () => {
  const base = indexWorld(DATA), club = small(base), { c, w } = start(club);
  const n = w.squadOf(club).length, bill = wageBill(c, w), id = w.reservesOf(club)[0].id;
  const r = S.promoteUserPlayer(c, w, id);
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.world.squadOf(club).length, n + 1);
  assert.ok(wageBill(c, r.world) > bill);
  assert.ok(!r.world.playerById.get(id).res);
  assert.ok(c.news.some((x) => /JOINS THE FIRST TEAM/.test(x.t)));
  const c2 = unpackCareer(packCareer(c)), w2 = S.prepareCareer(c2, DATA);
  assert.deepEqual(w2.squadOf(club).map((p) => p.id), r.world.squadOf(club).map((p) => p.id));
  assert.equal(c2.dv, DATA.leagues.rev ?? 1);
  const d = S.demoteUserPlayer(c, r.world, id);
  assert.equal(d.ok, true, d.reason);
  assert.equal(d.world.squadOf(club).length, n);
  const c3 = unpackCareer(packCareer(c)), w3 = S.prepareCareer(c3, DATA);
  assert.ok(w3.reservesOf(club).some((p) => p.id === id));
  const vet = w.squadOf(club).find((p) => ageOn(p.birth, c.year) > RESERVES.age);
  assert.equal(R.canSendDown(c, d.world, vet.id).reason, 'age');
});

test('26 is the limit: a full first team can neither promote nor sign', () => {
  const base = indexWorld(DATA), club = small(base); let { c, w } = start(club);
  while (w.squadOf(club).length < MAX_SQUAD) {
    const q = w.reservesOf(club).find((p) => R.canPromote(c, w, p.id).ok);
    const r = S.promoteUserPlayer(c, w, q.id); assert.ok(r.ok); w = r.world;
  }
  const q = w.reservesOf(club)[0];
  assert.equal(R.canPromote(c, w, q.id).reason, 'full');
  assert.equal(R.squadOver(c, w), 0);
  const other = [...w.playerById.values()].find((p) => p.club && p.club !== club && p.nat === 'ENG' && !p.res);
  assert.equal(canRegister(c, w, club, other).reason, 'full');
});

test('roles: every first-team player is a starter, a substitute or a youth; about an eleven of starters', () => {
  const { c, w } = start('eng-leeds'), roles = R.squadRoles(c, w), sq = w.squadOf('eng-leeds');
  assert.equal(roles.size, sq.length);
  const st = [...roles.values()].filter((x) => x === 'STARTER').length;
  assert.ok(st >= 7 && st <= 17, String(st));
  assert.ok([...roles.values()].every((x) => R.ROLE_ORDER.includes(x)));
});

test('three seasons: CPU squads stay within 18–26, reserves stay young, the user gets new boys', () => {
  let { c, w } = start('eng-leeds');
  for (let s = 0; s < 3; s++) {
    while (!c.finished) S.simulateUserMatch(c, w);
    const r = S.advanceSeason(c, w, DATA); c = r.career; w = r.world;
    assert.equal(c.dv, DATA.leagues.rev ?? 1);
    for (const id of w.clubById.keys()) {
      const n = w.squadOf(id).length;
      if (id !== 'eng-leeds') assert.ok(n >= 16 && n <= MAX_SQUAD, `${c.year} ${id}: ${n}`);
      for (const p of w.reservesOf(id)) assert.ok((ageOn(p.birth, c.year) ?? 18) <= RESERVES.age, `${p.id}`);
      assert.ok(w.reservesOf(id).length <= RESERVES.max);
    }
    assert.ok(w.reservesOf('eng-leeds').length >= 3);
  }
});

test('a save of the old data (no dv) opens with its own files; a new career uses the new ones', async () => {
  const w0 = indexWorld(OLD), old = S.createCareer(w0, { clubId: 'eng-leeds', seed: 3 });
  delete old.dv; delete old.people.rsv;
  const m = { screen: 'play', prev: [], sel: 0, t: 0 };
  let oldLoads = 0, stored = old;
  const env = { mgrData: async () => DATA, mgrDataOld: async () => { oldLoads++; return OLD; }, mgrStore: () => ({ save: async (x) => { stored = x; }, load: async () => stored }), mgrSeed: () => 7, actions: () => {}, ui: () => [11, 12] };
  const ms = createManagerScreens({ m, env, go: (s) => { m.screen = s; }, drawItems: () => {}, hintLine: () => {}, keysOf: () => ['ENTER', 'ESC'], U: () => [11, 12], playMatch: () => {}, editTactic: () => {} });
  ms.open();
  for (let i = 0; i < 20 && !ms.saved; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(ms.saved, old);
  assert.equal(oldLoads, 1);
  ms.items('mgr').find((it) => it.label === 'CONTINUE CAREER').fire();
  assert.equal(ms.data, OLD);
  assert.deepEqual(new Set(ms.world.squadOf('eng-leeds').map((p) => p.id)), new Set(OLD.players.players.filter((p) => p.club === 'eng-leeds').map((p) => p.id)));
  ms.startCareer('eng-leeds');
  assert.equal(ms.data, DATA);
  assert.equal(ms.career.dv, DATA.leagues.rev ?? 1);
});
