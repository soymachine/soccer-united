// U20 M4 (orchestrator) — shared market rules (src/game/manager/transfer.js) and the in-place
// world refresh (people.js refreshWorld). node --test, real data files, assertions on ids only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { careerWorld, emptyPeople, refreshWorld } from '../src/game/manager/people.js';
import * as S from '../src/game/manager/season.js';
import * as T from '../src/game/manager/transfer.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager/1990', f), 'utf8'));
const DATA = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const fresh = (club = 'eng-luton', seed = 7) => { const w = careerWorld(DATA, emptyPeople()); return { w, c: S.createCareer(w, { clubId: club, seed }) }; };

test('windows: summer weeks 0..3, winter ≈ January, closed otherwise and after the season', () => {
  const { c } = fresh();
  const G = c.G;
  const at = (w) => T.windowAt({ ...c, week: w });
  assert.deepEqual([0, 1, 2, 3].map((w) => at(w).kind), ['summer', 'summer', 'summer', 'summer']);
  assert.equal(at(0).weeksLeft, 4);
  assert.equal(at(4).open, false);
  assert.equal(at(4).next.kind, 'winter');
  const ws = Math.floor(T.MKT.winterAt * G);
  assert.equal(at(ws).kind, 'winter');
  assert.equal(at(ws + 3).open, true);
  assert.equal(at(ws + 4).open, false);
  assert.equal(at(ws + 4).next.kind, 'summer');
  assert.equal(T.windowAt({ ...c, week: 0, finished: true }).open, false);
});

test('foreign players: British/Irish exempt in England, limit 3, grandfathered clubs cannot add', () => {
  const { w, c } = fresh();
  assert.equal(T.isForeign({ nat: 'SCO' }, 'ENG'), false);
  assert.equal(T.isForeign({ nat: 'NED' }, 'ENG'), true);
  assert.equal(T.isForeign({ nat: 'SCO' }, 'ITA'), true);
  assert.equal(T.isForeign({ nat: 'ITA' }, 'ITA'), false);
  for (const l of w.leagues) for (const id of l.clubs) assert.equal(T.foreignLimitOf(c, w, id), 3);
  // a club at/over the limit cannot register a foreigner, but can a native
  const over = [...w.clubById.keys()].find((id) => T.foreignCount(w, id) >= 3);
  assert.ok(over);
  const k = w.clubById.get(over).country;
  const foreigner = [...w.playerById.values()].find((p) => T.isForeign(p, k));
  const native = [...w.playerById.values()].find((p) => p.nat === k);
  assert.equal(T.canRegister(c, w, over, foreigner).reason, 'foreign');
  assert.equal(T.canRegister(c, w, over, native).ok, true);
});

test('seller stance: roles, asking price by role / contract, key players and squad bounds', () => {
  const { w, c } = fresh();
  const club = 'ita-milano', sq = w.squadOf(club);
  const roles = sq.map((p) => T.roleOf(w, club, p.id));
  assert.equal(roles.filter((r) => r === 'key').length, 3);
  assert.equal(roles.filter((r) => r === 'xi').length, 8);
  const key = sq.find((p) => T.roleOf(w, club, p.id) === 'key');
  const st = T.sellerStance(c, w, key.id);
  assert.equal(st.forSale, false);
  assert.equal(st.reason, 'key');
  assert.equal(T.sellerStance(c, w, key.id, { bid: 2 * key.value }).forSale, true);
  const bench = sq.find((p) => p.pos !== 'GK' && T.roleOf(w, club, p.id) === 'bench');   // (one of two keepers may not leave)
  const sb = T.sellerStance(c, w, bench.id);
  assert.ok(sb.forSale);
  assert.ok(sb.asking >= T.MKT.priceMin && sb.asking % T.MKT.priceRound === 0);
  assert.ok(sb.min < sb.asking);
  // listing makes it cheaper
  T.marketState(c).listed[bench.id] = 1;
  assert.ok(T.sellerStance(c, w, bench.id).asking <= sb.asking);
  // a 16-man squad cannot sell
  const small = [...w.clubById.keys()].map((id) => [id, w.squadOf(id).length]).sort((a, b) => a[1] - b[1])[0];
  assert.ok(small[1] >= 16);
});

test('personal terms: stepping down costs more, a free agent less; termsAnswer accepts its own counter', () => {
  const { w, c } = fresh();
  const p = w.squadOf('ita-milano').find((q) => T.roleOf(w, 'ita-milano', q.id) === 'bench');
  const big = T.termsNeed(c, w, p.id, 'esp-barcelona', 3), small = T.termsNeed(c, w, p.id, 'eng-luton', 3);
  assert.ok(small > big * 0.95, `${small} vs ${big}`);
  const a = T.termsAnswer(c, w, p.id, 'eng-luton', { wage: 1000, years: 3, bonus: 0 });
  assert.equal(a.ok, false);
  assert.equal(a.reason, 'low');
  assert.equal(T.termsAnswer(c, w, p.id, 'eng-luton', a.counter).ok, true);
  // a bigger sign-on fee can replace some wage
  const lessWage = { wage: Math.round(a.counter.wage * 0.95), years: 3, bonus: a.counter.bonus + Math.ceil(0.05 * a.counter.wage * 36 / T.MKT.bonusK) + 1000 };
  assert.equal(T.termsAnswer(c, w, p.id, 'eng-luton', lessWage).ok, true);
});

test('moves: transfer, loan and loan return in the overlay; refreshWorld keeps the object', () => {
  const { w, c } = fresh();
  const ref = w;
  const p = w.squadOf('ita-milano').find((q) => T.roleOf(w, 'ita-milano', q.id) === 'surplus');
  T.executeTransfer(c, w, { id: p.id, to: 'eng-luton', fee: 100000, wage: 9000, years: 3 });
  refreshWorld(w, c.people, c.year);
  assert.equal(w, ref);
  assert.equal(w.playerById.get(p.id).club, 'eng-luton');
  assert.deepEqual(w.playerById.get(p.id).contract, { until: c.year + 3, wage: 9000 });
  assert.ok(w.squadOf('eng-luton').some((q) => q.id === p.id));
  assert.ok(!w.squadOf('ita-milano').some((q) => q.id === p.id));
  assert.ok(T.joinedThisSeason(c, p.id, 'eng-luton'));
  assert.equal(T.sellerStance(c, w, p.id).reason, 'new');
  const q = w.squadOf('ita-milano').find((x) => T.roleOf(w, 'ita-milano', x.id) === 'surplus');
  T.executeLoan(c, w, { id: q.id, to: 'eng-luton' });
  refreshWorld(w, c.people, c.year);
  assert.equal(w.playerById.get(q.id).club, 'eng-luton');
  assert.equal(c.people.p[q.id].ln.from, 'ita-milano');
  assert.deepEqual(T.returnLoans(c.people, c.year), [q.id]);
  refreshWorld(w, c.people, c.year);
  assert.equal(w.playerById.get(q.id).club, 'ita-milano');
  assert.equal(c.mkt.tx.length, 2);
});

test('kitties: by reputation and tier; credit and debit', () => {
  const { w, c } = fresh();
  assert.ok(T.kittyOf(c, w, 'ita-milano') > T.kittyOf(c, w, 'eng-luton'));
  const k0 = T.kittyOf(c, w, 'eng-luton'), b0 = c.fin.budget.transfer;
  T.creditSale(c, w, 'eng-luton', 40000);           // the user's club: the board's budget, not a kitty
  assert.equal(T.kittyOf(c, w, 'eng-luton'), k0);
  assert.equal(c.fin.budget.transfer, b0 + T.MKT.saleShare * 40000);
  const cpu = 'ita-milano', m0 = T.kittyOf(c, w, cpu);
  T.creditSale(c, w, cpu, 1000); T.debitKitty(c, w, cpu, 400);
  assert.equal(T.kittyOf(c, w, cpu), m0 + 600);
});
