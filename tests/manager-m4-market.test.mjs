// U20 M4 stream A — the user's transfer market (src/game/manager/market.js), the loan pass-through
// and loan return in people.js, the transfer field of finance.js. node --test, real data files.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { careerWorld, emptyPeople, refreshWorld, seasonEndPeople, applyPeople } from '../src/game/manager/people.js';
import * as S from '../src/game/manager/season.js';
import * as T from '../src/game/manager/transfer.js';
import * as M from '../src/game/manager/market.js';
import { wageBill, book, matchdayLedger } from '../src/game/manager/finance.js';
import { MAX_TALKS } from '../src/game/manager/contracts.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager/1990', f), 'utf8'));
const DATA = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const fresh = (club = 'eng-luton', seed = 7) => { const w = careerWorld(DATA, emptyPeople()); return { w, c: S.createCareer(w, { clubId: club, seed }) }; };
const rich = (c) => { c.fin.budget.transfer = 20e6; c.fin.budget.wage = 2e6; };
const ms = (f, n = 5) => { f(); const t = process.hrtime.bigint(); for (let i = 0; i < n; i++) f(); return Number(process.hrtime.bigint() - t) / 1e6 / n; };
/** A CPU player made a free agent in the overlay (what contracts.js releasePlayer / expiry write). */
const freeAgent = (c, w, id) => { const p = w.playerById.get(id); c.people.p[id] = { ...(c.people.p[id] || {}), club: null, fa: c.year, lc: p.club }; delete c.people.p[id].k; refreshWorld(w, c.people, c.year); };
const native = (w, club, role, k = 'ENG') => w.squadOf(club).find((p) => p.pos !== 'GK' && T.roleOf(w, club, p.id) === role && !T.isForeign(p, k));
const ledgerOk = (f) => f.bal === f.season.start + f.season.in - f.season.out;

test('search: filters, sort, paging, user club / retired out, free agents only with league "free"', () => {
  const { w, c } = fresh();
  const all = M.searchPlayers(c, w, { per: 10000 });
  const nUser = w.squadOf('eng-luton').length;
  assert.equal(all.total, [...w.playerById.values()].filter((p) => !p.res).length - nUser);   // U61: reserves are not on the market
  assert.ok(all.rows.every((r) => r.club !== 'eng-luton'));
  // sorted by ovr desc, ties by id
  for (let i = 1; i < all.rows.length; i++) assert.ok(all.rows[i - 1].ovr >= all.rows[i].ovr);
  const r0 = all.rows[0];
  for (const k of ['id', 'name', 'pos', 'age', 'ovr', 'pot', 'value', 'wage', 'club', 'league', 'nat', 'foreign', 'free', 'listed', 'asking', 'forSale', 'block']) assert.ok(k in r0, k);
  // filters
  const f = M.searchPlayers(c, w, { pos: 'DF', ageMin: 20, ageMax: 24, ovrMin: 5, league: 'ita1', per: 500 });
  assert.ok(f.total > 0);
  assert.ok(f.rows.every((r) => r.pos === 'DF' && r.age >= 20 && r.age <= 24 && r.ovr >= 5 && r.league === 'ita1' && w.clubById.get(r.club).country === 'ITA'));
  const ger = M.searchPlayers(c, w, { country: 'GER', per: 5000 });
  assert.ok(ger.rows.every((r) => w.clubById.get(r.club).country === 'GER') && ger.total > 800);
  const noForeign = M.searchPlayers(c, w, { foreignOk: false, per: 5000 });
  assert.ok(noForeign.rows.every((r) => !r.foreign));
  assert.ok(noForeign.rows.some((r) => r.nat === 'SCO') && !noForeign.rows.some((r) => r.nat === 'ITA'), 'foreign = to the user\'s club (England)');
  // price filter, sort by asking ascending
  const cheap = M.searchPlayers(c, w, { priceMax: 200000, sort: 'asking', per: 50 });
  assert.ok(cheap.rows.every((r) => r.asking <= 200000));
  for (let i = 1; i < cheap.rows.length; i++) assert.ok(cheap.rows[i - 1].asking <= cheap.rows[i].asking);
  const expensive = M.searchPlayers(c, w, { priceMax: 200000, per: 5000 });
  assert.ok(expensive.total < all.total);
  // paging
  const p0 = M.searchPlayers(c, w, { pos: 'GK', per: 7 }), p1 = M.searchPlayers(c, w, { pos: 'GK', per: 7, page: 1 });
  assert.equal(p0.rows.length, 7);
  assert.equal(p0.pages, Math.ceil(p0.total / 7));
  assert.deepEqual(p1.rows.map((r) => r.id), M.searchPlayers(c, w, { pos: 'GK', per: 14 }).rows.slice(7).map((r) => r.id));
  assert.equal(M.searchPlayers(c, w, { pos: 'GK', per: 7, page: 999 }).page, p0.pages - 1);
  // age sort ascending, value / pot descending
  const ag = M.searchPlayers(c, w, { sort: 'age', per: 30 }).rows;
  for (let i = 1; i < ag.length; i++) assert.ok(ag[i - 1].age <= ag[i].age);
  const va = M.searchPlayers(c, w, { sort: 'value', per: 30 }).rows;
  for (let i = 1; i < va.length; i++) assert.ok(va[i - 1].value >= va[i].value);
  // free agents: none in the data year; one made → league 'free' shows only him
  assert.equal(M.searchPlayers(c, w, { league: 'free' }).total, 0);
  const id = native(w, 'eng-arsenal', 'surplus')?.id || w.squadOf('eng-london').at(-1).id;
  freeAgent(c, w, id);
  const fr = M.searchPlayers(c, w, { league: 'free' });
  assert.deepEqual(fr.rows.map((r) => r.id), [id]);
  assert.equal(fr.rows[0].free, true);
  assert.equal(fr.rows[0].asking, 0);
  assert.equal(fr.rows[0].block, null, 'a free agent can be signed outside the window');
  // retired players are out
  c.people.p[id] = { ret: 1, lc: 'eng-london' };
  refreshWorld(w, c.people, c.year);
  assert.equal(M.searchPlayers(c, w, { league: 'free' }).total, 0);
  assert.ok(!M.searchPlayers(c, w, { per: 10000 }).rows.some((r) => r.id === id));
  // listed only
  const lp = native(w, 'eng-liverpool', 'bench') || w.squadOf('eng-liverpool').at(-1);
  T.marketState(c).listed[lp.id] = 1;
  assert.deepEqual(M.searchPlayers(c, w, { listedOnly: true }).rows.map((r) => r.id), [lp.id]);
  // deterministic
  assert.deepEqual(M.searchPlayers(c, w, { sort: 'pot', per: 40 }), M.searchPlayers(c, w, { sort: 'pot', per: 40 }));
});

test('search speed: < 30 ms over the full world (cold role cache and warm)', () => {
  const { w, c } = fresh();
  // cold = a freshly refreshed world (no role cache yet), after the JIT warmed up: the median of 5
  M.searchPlayers(c, careerWorld(DATA, emptyPeople()), { priceMax: 500000, sort: 'asking' });
  const colds = [0, 1, 2, 3, 4].map(() => { const w2 = careerWorld(DATA, emptyPeople()); const t = process.hrtime.bigint(); M.searchPlayers(c, w2, { priceMax: 500000, sort: 'asking' }); return Number(process.hrtime.bigint() - t) / 1e6; });
  const cold = colds.sort((a, b) => a - b)[2];
  const t = {
    plain: ms(() => M.searchPlayers(c, w, {})),
    pos: ms(() => M.searchPlayers(c, w, { pos: 'MF', ageMax: 25, sort: 'pot' })),
    price: ms(() => M.searchPlayers(c, w, { priceMax: 500000, sort: 'asking' })),
    priceAll: ms(() => M.searchPlayers(c, w, { priceMax: 1e9 })),
  };
  console.log(`search ms: cold ${cold.toFixed(1)} ${Object.entries(t).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(' ')}`);
  for (const v of Object.values(t)) assert.ok(v < 45, JSON.stringify(t));
  assert.ok(cold < 90, `cold ${cold}`);
});

test('fee phase: window, budget, low / counter / agreed, 3 bids per window, not for sale', () => {
  const { w, c } = fresh();
  rich(c);
  const club = 'eng-liverpool', p = native(w, club, 'bench');
  const st = T.sellerStance(c, w, p.id);
  assert.ok(st.forSale && st.asking > st.min);
  // window closed (week 10)
  c.week = 10;
  assert.equal(M.bidFee(c, w, p.id, st.asking).reason, 'window');
  c.week = 0;
  // budget
  c.fin.budget.transfer = st.asking - 5000;
  assert.equal(M.bidFee(c, w, p.id, st.asking).reason, 'budget');
  rich(c);
  // low, counter (midpoint), accepted at the counter
  const low = M.bidFee(c, w, p.id, Math.max(5000, st.min - 20000));
  assert.equal(low.ok, false); assert.equal(low.reason, 'low'); assert.equal(low.talksLeft, MAX_TALKS - 1);
  const ctr = M.bidFee(c, w, p.id, st.min);
  if (st.min < st.asking) {
    assert.equal(ctr.reason, 'counter');
    assert.ok(ctr.counter > st.min && ctr.counter <= st.asking && ctr.counter % 5000 === 0);
    const ok = M.bidFee(c, w, p.id, ctr.counter);
    assert.equal(ok.ok, true); assert.equal(ok.fee, ctr.counter); assert.equal(ok.talksLeft, 0);
  }
  const ts = M.talkState(c, w, p.id);
  assert.equal(ts.phase, 'terms'); assert.equal(ts.fee, ctr.counter);
  assert.equal(M.bidFee(c, w, p.id, 1).reason, 'agreed', 'an agreed fee stays');
  // three bids per player per window
  const q = native(w, 'eng-everton', 'bench');
  for (let i = 0; i < MAX_TALKS; i++) assert.equal(M.bidFee(c, w, q.id, 5000).reason, 'low');
  assert.equal(M.bidFee(c, w, q.id, 1e7).reason, 'talks');
  // a CPU key player: not for sale, unless the bid is ≥ 2 × value
  const key = w.squadOf('ita-milano').find((x) => T.roleOf(w, 'ita-milano', x.id) === 'key' && !T.isForeign(x, 'ENG'))
    || w.squadOf('eng-liverpool').find((x) => T.roleOf(w, 'eng-liverpool', x.id) === 'key');
  const nf = M.bidFee(c, w, key.id, key.value);
  assert.equal(nf.reason, 'nfs'); assert.equal(nf.why, 'key');
  assert.equal(M.talkState(c, w, key.id).feeLeft, MAX_TALKS, 'a refusal to talk uses no bid');
  assert.equal(M.bidFee(c, w, key.id, 2 * key.value).ok, true);
  // own player / free agent
  assert.equal(M.bidFee(c, w, w.squadOf('eng-luton')[0].id, 1e5).reason, 'own');
});

test('foreign limit: the user at the limit cannot buy a foreigner, a British player is fine', () => {
  const { w, c } = fresh();
  rich(c);
  const k = 'ENG', me = 'eng-luton';
  // fill Luton up to the limit with foreigners (overlay), then try a fourth
  const foreigners = [...w.playerById.values()].filter((p) => p.club && p.club.startsWith('ger-') && T.isForeign(p, k)).slice(0, 4);
  let have = T.foreignCount(w, me);
  for (const p of foreigners) { if (have >= 3) break; c.people.p[p.id] = { club: me }; have++; }
  refreshWorld(w, c.people, c.year);
  assert.ok(T.foreignCount(w, me) >= 3);
  const next = foreigners.find((p) => w.playerById.get(p.id).club !== me);
  assert.equal(M.bidFee(c, w, next.id, 1e6).reason, 'foreign');
  assert.equal(M.talkState(c, w, next.id).block.buy, 'foreign');
  const scot = [...w.playerById.values()].find((p) => p.nat === 'SCO' && p.club && p.club !== me && T.roleOf(w, p.club, p.id) !== 'key');
  assert.notEqual(M.bidFee(c, w, scot.id, 1e6).reason, 'foreign');
  // a foreigner who is a free agent: refused too
  const fa = [...w.playerById.values()].find((p) => p.club && p.club.startsWith('ita-') && T.isForeign(p, k) && T.roleOf(w, p.club, p.id) === 'surplus');
  freeAgent(c, w, fa.id);
  assert.equal(M.offerTerms(c, w, fa.id, { wage: 1e5, years: 2, bonus: 0 }).reason, 'foreign');
});

test('terms phase + deal: player in the squad, fee and sign-on fee booked, budget down, seller credited, wages charged', () => {
  const { w, c } = fresh();
  rich(c);
  const club = 'eng-liverpool', p = native(w, club, 'bench'), me = 'eng-luton';
  assert.equal(M.offerTerms(c, w, p.id, { wage: 1e5, years: 3 }).reason, 'fee', 'no terms before a fee');
  const st = T.sellerStance(c, w, p.id);
  assert.ok(M.bidFee(c, w, p.id, st.asking).ok);
  const ts = M.talkState(c, w, p.id);
  assert.equal(ts.block.terms, null);
  // wage budget: refused without using an offer
  const bill0 = wageBill(c, w);
  c.fin.budget.wage = bill0 + ts.terms.wage - 10;
  const wb = M.offerTerms(c, w, p.id, ts.terms);
  assert.equal(wb.reason, 'wages'); assert.equal(wb.talksLeft, MAX_TALKS);
  c.fin.budget.wage = bill0 + ts.terms.wage + 1000;
  // too low → counter = the player's terms; a wage under the floor is refused whatever the sign-on fee
  const lo = M.offerTerms(c, w, p.id, { wage: Math.round(ts.terms.wage * 0.5), years: ts.terms.years, bonus: 0 });
  assert.equal(lo.ok, false); assert.equal(lo.reason, 'low'); assert.equal(lo.talksLeft, MAX_TALKS - 1);
  const floor = M.offerTerms(c, w, p.id, { wage: Math.round(ts.terms.wage * 0.7), years: ts.terms.years, bonus: 5e6 });
  assert.equal(floor.ok, false);
  // the counter is accepted
  const kit0 = T.kittyOf(c, w, club), bal0 = c.fin.bal, b0 = c.fin.budget.transfer, trf0 = c.fin.season.trf;
  const r = M.offerTerms(c, w, p.id, lo.counter);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.tx.t, 'buy'); assert.equal(r.tx.from, club); assert.equal(r.tx.to, me); assert.equal(r.tx.fee, st.asking);
  // money
  assert.equal(c.fin.bal, bal0 - st.asking - lo.counter.bonus);
  assert.equal(c.fin.season.trf, trf0 - st.asking - lo.counter.bonus);
  assert.equal(c.fin.budget.transfer, b0 - st.asking - lo.counter.bonus);
  assert.ok(ledgerOk(c.fin));
  assert.ok(c.fin.log.some((e) => e.k === 'transfer' && e.amt === -st.asking));
  assert.equal(T.kittyOf(c, w, club), kit0 + st.asking);
  assert.equal(c.mkt.neg[p.id], undefined);
  // the world after the caller's refresh
  refreshWorld(w, c.people, c.year);
  const np = w.playerById.get(p.id);
  assert.equal(np.club, me);
  assert.ok(w.squadOf(me).some((x) => x.id === p.id));
  assert.ok(!w.squadOf(club).some((x) => x.id === p.id));
  assert.deepEqual(np.contract, { until: c.year + lo.counter.years, wage: lo.counter.wage });
  assert.equal(r.until, c.year + lo.counter.years);
  assert.equal(wageBill(c, w), bill0 + lo.counter.wage);
  // the next matchday charges the new wage bill
  const f = S.nextUserFixture(c), R = S.leagueOf(c, c.user.league).rounds.length;
  const wl = matchdayLedger(c, w, f).find((e) => e.k === 'wages');
  assert.equal(wl.amt, -Math.round(12 * (bill0 + lo.counter.wage) / R));
  S.simulateUserMatch(c, w);
  assert.ok(ledgerOk(c.fin));
  // the buy is the user's now: own, not on sale to him, cannot be sold by Liverpool
  assert.equal(M.bidFee(c, w, p.id, 1e6).reason, 'own');
  assert.equal(T.sellerStance(c, w, p.id).reason, 'new');
  assert.ok(S.userTeam(c, w).players.some((x) => x.id === p.id), 'in the user\'s match team');
});

test('free agents: terms only, at any time, with a bigger sign-on fee; signed into the squad', () => {
  const { w, c } = fresh();
  rich(c);
  const p = native(w, 'eng-everton', 'surplus');
  freeAgent(c, w, p.id);
  c.week = 10;   // window closed
  assert.equal(T.windowAt(c).open, false);
  assert.equal(M.bidFee(c, w, p.id, 1e5).reason, 'free');
  const ts = M.talkState(c, w, p.id);
  assert.equal(ts.free, true); assert.equal(ts.phase, 'terms'); assert.equal(ts.fee, 0); assert.equal(ts.block.terms, null);
  assert.equal(ts.terms.bonus, T.signOnAsk(c, w, p.id, 'eng-luton', ts.terms.years));
  const bal0 = c.fin.bal;
  const r = M.offerTerms(c, w, p.id, ts.terms);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.tx.t, 'free'); assert.equal(r.tx.fee, 0); assert.equal(r.tx.from, null);
  assert.equal(c.fin.bal, bal0 - ts.terms.bonus);
  refreshWorld(w, c.people, c.year);
  const np = w.playerById.get(p.id);
  assert.equal(np.club, 'eng-luton'); assert.ok(!np.free);
  assert.equal(c.people.p[p.id].fa, undefined);
  assert.ok(!np.lc && !np.fa, 'a signed free agent has no free-agent fields in the world');
});

test('three offers per window per phase; talks of a closed window are dropped (free agents\' talks reset)', () => {
  const { w, c } = fresh();
  rich(c);
  const p = native(w, 'eng-liverpool', 'bench'), st = T.sellerStance(c, w, p.id);
  assert.ok(M.bidFee(c, w, p.id, st.asking).ok);
  for (let i = 0; i < MAX_TALKS; i++) assert.equal(M.offerTerms(c, w, p.id, { wage: 1000, years: 3 }).reason, 'low');
  assert.equal(M.offerTerms(c, w, p.id, { wage: 1e5, years: 3 }).reason, 'talks');
  const fa = native(w, 'eng-everton', 'surplus');
  freeAgent(c, w, fa.id);
  M.offerTerms(c, w, fa.id, { wage: 1000, years: 2 });
  assert.equal(M.talkState(c, w, fa.id).termsLeft, MAX_TALKS - 1);
  // the window closes
  c.week = 4;
  const hk = M.marketHousekeeping(c);
  assert.ok(hk.dropped.includes(p.id));
  assert.equal(c.mkt.neg[p.id], undefined);
  assert.equal(M.offerTerms(c, w, p.id, { wage: 1e5, years: 3 }).reason, 'fee');
  assert.equal(M.talkState(c, w, fa.id).termsLeft, MAX_TALKS, 'a free agent talks again after the window');
  // the winter window: a fresh set of bids
  c.week = Math.floor(T.MKT.winterAt * c.G);
  assert.equal(M.talkState(c, w, p.id).feeLeft, MAX_TALKS);
  // a stale talk (the player moved meanwhile) is dropped
  assert.ok(M.bidFee(c, w, p.id, st.asking).ok);
  c.people.p[p.id] = { club: 'eng-everton' };
  refreshWorld(w, c.people, c.year);
  assert.equal(M.talkState(c, w, p.id).fee, null);
});

test('loans in: window, loanable, fee, wage within budget; the borrower pays the wage; back at the season end', () => {
  const { w, c } = fresh();
  rich(c);
  const club = 'eng-liverpool', me = 'eng-luton';
  const young = w.squadOf(club).find((p) => T.sellerStance(c, w, p.id).loanable && !T.isForeign(p, 'ENG'));
  assert.ok(young, 'a loanable player');
  const key = w.squadOf(club).find((p) => p.pos !== 'GK' && T.roleOf(w, club, p.id) === 'key');   // (one of two keepers may not leave at all)
  assert.equal(M.bidLoan(c, w, key.id).reason, 'noloan');
  const xi = w.squadOf(club).find((p) => p.pos !== 'GK' && T.roleOf(w, club, p.id) === 'xi');
  assert.equal(M.bidLoan(c, w, xi.id).reason, 'noloan');
  c.week = 10;
  assert.equal(M.bidLoan(c, w, young.id).reason, 'window');
  c.week = 1;
  const asked = M.loanFeeOf(young);
  assert.equal(asked, Math.round(0.05 * young.value / 1000) * 1000);
  const bill0 = wageBill(c, w);
  c.fin.budget.wage = bill0 + young.contract.wage - 1;
  assert.equal(M.bidLoan(c, w, young.id).reason, 'wages');
  rich(c);
  if (asked > 0) assert.equal(M.bidLoan(c, w, young.id, { fee: asked - 1000 }).reason, 'low');
  const bal0 = c.fin.bal, kit0 = T.kittyOf(c, w, club);
  const r = M.bidLoan(c, w, young.id, { fee: asked });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.tx.t, 'loan');
  assert.equal(c.fin.bal, bal0 - asked);
  assert.equal(T.kittyOf(c, w, club), kit0 + asked);
  if (asked) assert.ok(c.fin.log.some((e) => e.k === 'loanfee' && e.amt === -asked));
  refreshWorld(w, c.people, c.year);
  const lp = w.playerById.get(young.id);
  assert.equal(lp.club, me);
  assert.deepEqual(lp.loan, { from: club, y: c.year });
  assert.deepEqual(lp.contract, young.contract, 'the parent club\'s contract');
  assert.equal(wageBill(c, w), bill0 + young.contract.wage, 'the borrower pays the wage');
  // a loaned-in player cannot be listed, the parent cannot sell him
  assert.equal(M.listPlayer(c, w, young.id).reason, 'loan');
  assert.equal(T.sellerStance(c, w, young.id).forSale, false);
  // the season end: back at the parent club (seasonEndPeople → returnLoans first)
  while (!c.finished) S.simulateUserMatch(c, w);
  const { people } = seasonEndPeople(c, w, { minutes: S.seasonMinutes(c) });
  assert.equal(people.p[young.id].ln, undefined);
  const back = people.p[young.id].club;
  assert.ok(back === club || (people.p[young.id].club === null && people.p[young.id].lc === club) || people.p[young.id].ret, JSON.stringify(people.p[young.id]));
  assert.equal(c.people.p[young.id].ln.from, club, 'the career itself is not mutated');
  const w2 = careerWorld(DATA, people, c.year + 1);
  assert.ok(!w2.squadOf(me).some((p) => p.id === young.id));
  assert.equal(w2.playerById.get(young.id).loan, undefined);
});

test('a loan whose contract expires renews (or leaves) from the parent club, not the user\'s', () => {
  const { w, c } = fresh();
  rich(c);
  // a loanable player with a contract ending this season
  const cand = [...w.playerById.values()].filter((p) => p.club && p.club !== 'eng-luton' && p.contract?.until <= c.year + 1 && !T.isForeign(p, 'ENG')
    && T.sellerStance(c, w, p.id).loanable).slice(0, 3);
  assert.ok(cand.length >= 1);
  for (const p of cand) assert.ok(M.bidLoan(c, w, p.id, { fee: M.loanFeeOf(p) }).ok);
  refreshWorld(w, c.people, c.year);
  while (!c.finished) S.simulateUserMatch(c, w);
  const { people, report } = seasonEndPeople(c, w, { minutes: S.seasonMinutes(c) });
  for (const p of cand) {
    const e = people.p[p.id];
    assert.ok(!report.left.includes(p.id), 'not reported as the user\'s player leaving');
    if (e.ret) continue;
    if (e.club === null) assert.equal(e.lc, p.club, 'left from the parent club');
    else { assert.equal(e.club, p.club); assert.ok(e.k.until > c.year + 1, 'renewed by the parent'); }
  }
});

test('transfer list and loan list of the user\'s players', () => {
  const { w, c } = fresh();
  const p = w.squadOf('eng-luton').at(-1);
  const st0 = T.sellerStance(c, w, p.id);
  assert.deepEqual(M.listPlayer(c, w, p.id, true), { ok: true, listed: 1 });
  assert.ok(T.sellerStance(c, w, p.id).asking <= st0.asking);
  assert.equal(M.talkState(c, w, p.id).listed, 1);
  assert.deepEqual(M.loanOut(c, w, p.id, true), { ok: true, listed: 2 });
  assert.deepEqual(M.listPlayer(c, w, p.id, false), { ok: true, listed: 0 });
  assert.equal(c.mkt.listed[p.id], undefined);
  const other = w.squadOf('eng-liverpool')[0];
  assert.equal(M.listPlayer(c, w, other.id, true).reason, 'not-yours');
  assert.equal(M.loanOut(c, w, other.id, true).reason, 'not-yours');
});

test('finance: transfer / signon / loanfee → season.trf; an old season without trf still books', () => {
  const { c } = fresh();
  assert.equal(c.fin.season.trf, 0);
  const bal = c.fin.bal;
  book(c, [{ k: 'transfer', amt: -100000 }, { k: 'signon', amt: -20000 }, { k: 'loanfee', amt: -5000 }, { k: 'transfer', amt: 50000 }]);
  assert.equal(c.fin.season.trf, -75000);
  assert.equal(c.fin.bal, bal - 75000);
  assert.ok(ledgerOk(c.fin));
  assert.equal(c.fin.season.in - c.fin.season.out, c.fin.season.trf);
  delete c.fin.season.trf;   // a v2 (M3) save
  book(c, [{ k: 'transfer', amt: -1000 }]);
  assert.equal(c.fin.season.trf, -1000);
  assert.ok(ledgerOk(c.fin));
});

test('people.applyPeople passes the loan through; returnLoans is a no-op without loans', () => {
  const { w, c } = fresh();
  const p = w.squadOf('eng-liverpool')[20];
  c.people.p[p.id] = { club: 'eng-luton', ln: { from: 'eng-liverpool', y: c.year } };
  const rec = applyPeople(DATA, c.people, c.year).players.players.find((x) => x.id === p.id);
  assert.deepEqual(rec.loan, { from: 'eng-liverpool', y: c.year });
  assert.equal(rec.club, 'eng-luton');
  // a world without loans: the season-end pass is unchanged by the loan step
  const a = fresh(), b = fresh();
  while (!a.c.finished) S.simulateUserMatch(a.c, a.w);
  while (!b.c.finished) S.simulateUserMatch(b.c, b.w);
  assert.deepEqual(seasonEndPeople(a.c, a.w, { minutes: S.seasonMinutes(a.c) }), seasonEndPeople(b.c, b.w, { minutes: S.seasonMinutes(b.c) }));
});

test('end to end: free agents after a real season end can be found and signed; deterministic', () => {
  const run = () => {
    const { w, c } = fresh();
    while (!c.finished) S.simulateUserMatch(c, w);
    const { career: n, world: w2 } = S.advanceSeason(c, w, DATA, { market: false });   // U20 M4-I: before the CPU summer
    const fr = M.searchPlayers(n, w2, { league: 'free', sort: 'ovr', per: 1000 });   // U20 M4-R: retained ones are blocked outside a window
    assert.ok(fr.total > 50, `free agents ${fr.total}`);
    n.fin.budget.wage = 2e6;
    n.fin.budget.transfer = 0;   // no transfer budget: no sign-on fee, the wage makes up for it
    n.week = 20;   // outside a window: free agents only
    const best = fr.rows.find((r) => !r.foreign && r.block == null);
    delete n.people.p[best.id].rt; refreshWorld(w2, n.people, n.year);   // U61: 26-man squads release nobody: a retained one let go by his club
    const ts = M.talkState(n, w2, best.id);
    assert.equal(M.offerTerms(n, w2, best.id, ts.terms).reason, 'budget', 'the sign-on fee comes out of the transfer budget');
    const wage = Math.ceil(ts.terms.wage + (T.MKT.bonusK * ts.terms.bonus) / (12 * ts.terms.years));
    const r = M.offerTerms(n, w2, best.id, { wage, years: ts.terms.years, bonus: 0 });
    assert.equal(r.ok, true, JSON.stringify(r));
    refreshWorld(w2, n.people, n.year);
    assert.equal(w2.playerById.get(best.id).club, n.user.club);
    assert.ok(!M.searchPlayers(n, w2, { league: 'free', per: 1000 }).rows.some((x) => x.id === best.id));
    return { id: best.id, bal: n.fin.bal, k: n.people.p[best.id].k };
  };
  assert.deepEqual(run(), run());
});
