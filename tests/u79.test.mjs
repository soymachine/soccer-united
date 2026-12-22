// tests/u79.test.mjs — U79: transfers in parts, bonuses and resale shares (manager/deals.js); characters and the captain (character.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { indexWorld } from '../src/game/manager/squad.js';
import * as S from '../src/game/manager/season.js';
import * as D from '../src/game/manager/deals.js';
import * as K from '../src/game/manager/character.js';
import { canRegister, sellerStance, termsNeed, signOnAsk, executeTransfer } from '../src/game/manager/transfer.js';
import { talkState } from '../src/game/manager/market.js';
import { moraleOf } from '../src/game/manager/staff.js';
import { moodFactor } from '../src/game/manager/contracts.js';

const r = (f) => JSON.parse(fs.readFileSync(new URL(`../data/manager/1990/${f}`, import.meta.url)));
const data = { leagues: r('leagues.json'), clubs: r('clubs.json'), players: r('players.json') };
function career(clubId = 'eng-southampton', seed = 5) { const c = S.createCareer(indexWorld(data), { clubId, seed }), w = S.prepareCareer(c, data); return { c, w }; }
/** A player of another club of the league who can be bought for between lo and hi. */
function target(c, w, lo, hi) {
  for (const id of c.leagues.find((l) => l.id === c.user.league).clubs) {
    if (id === c.user.club) continue;
    for (const p of w.squadOf(id)) { const s = sellerStance(c, w, p.id); if (s.forSale && s.asking >= lo && s.asking <= hi && canRegister(c, w, c.user.club, p).ok) return { p, s, club: id }; }
  }
  return null;
}
function buy(c, w, t, how) {
  const fee = D.feeFor(t.s.asking, how, t.p.value), b = S.bidUserFee(c, w, t.p.id, fee, how);
  assert.ok(b.ok, b.reason);
  assert.deepEqual(talkState(c, w, t.p.id).how, how.pay || how.extra ? how : null);
  const years = 3, wage = termsNeed(c, w, t.p.id, c.user.club, years), bonus = signOnAsk(c, w, t.p.id, c.user.club, years);
  c.fin.budget.wage = 1e7;
  const x = S.signUserTerms(c, w, t.p.id, { wage, years, bonus });
  assert.ok(x.ok, x.reason);
  return { fee, bonus };
}

test('terms: later money and promises are worth less than cash, the parts add up', () => {
  assert.equal(D.worthOf(100000, null, 1e6), 100000); assert.equal(D.feeFor(123456), 123456);
  assert.ok(D.worthOf(100000, { pay: 1 }, 0) < 100000); assert.ok(D.worthOf(100000, { pay: 2 }, 0) < D.worthOf(100000, { pay: 1 }, 0));
  assert.ok(D.worthOf(100000, { extra: 2 }, 100000) > D.worthOf(100000, { extra: 1 }, 100000));
  for (const pay of [0, 1, 2]) for (const extra of [0, 1, 2, 3]) {
    const how = { pay, extra }, fee = D.feeFor(400000, how, 420000);
    assert.ok(D.worthOf(fee, how, 420000) >= 400000, 'enough');
    assert.equal(D.nowOf(fee, how) + D.laterOf(fee, how).reduce((a, b) => a + b, 0), fee);
  }
  for (const i of [0, 1, 2]) { const s = D.saleSplit(333000, i); assert.equal(s.now + s.later, s.total); }
});

test('a purchase over the budget is possible in three summers, and the rest is paid in the next two', () => {
  const { c, w } = career(), b0 = c.fin.budget.transfer, t = target(c, w, b0 * 1.1, b0 * 1.9);
  assert.equal(S.bidUserFee(c, w, t.p.id, t.s.asking).reason, 'budget');
  const bal = c.fin.bal, how = { pay: 2, extra: 0 }, { fee, bonus } = buy(c, w, t, how);
  assert.equal(bal - c.fin.bal, D.nowOf(fee, how) + bonus);
  assert.equal(c.deals.owe.length, 2);
  const total = D.dealsTotal(c).owe; assert.equal(total, fee - D.nowOf(fee, how));
  while (!c.finished && !S.isSacked(c)) S.simulateUserMatch(c, w);
  assert.ok(!S.isSacked(c));
  const a = S.advanceSeason(c, w, data); assert.equal(a.career.deals.owe.length, 1); assert.ok(a.career.news.some((n) => /EARLIER SIGNINGS/.test(typeof n === 'string' ? n : n.t ?? JSON.stringify(n))));
  assert.deepEqual(S.loadCareer(S.serializeCareer(a.career)).deals, a.career.deals);
  assert.equal(c.deals.owe.length, 2, 'the old season is not touched');
});

test('the bonus is paid once, after 20 games; a resale share is paid when he is sold', () => {
  const { c, w } = career(), t = (c.fin.budget.transfer = 900000, target(c, w, 20000, 300000));
  buy(c, w, t, { pay: 0, extra: 3 });
  const b = c.deals.bon[t.p.id]; assert.equal(b.need, 20);
  let paid = []; for (let i = 0; i < 25; i++) paid.push(...D.dealsAfterMatch(c, [t.p.id]));
  assert.equal(paid.length, 1); assert.equal(paid[0].amt, b.amt);
  assert.equal(D.cutOf(c, t.p.id, 100000), 0);
});

test('a promised share of the next sale is owed', () => {
  const { c, w } = career('eng-southampton', 6), q = (c.fin.budget.transfer = 900000, target(c, w, 20000, 400000)); buy(c, w, q, { pay: 0, extra: 2 });
  assert.equal(D.cutOf(c, q.p.id, 100000), 20000);
});

test('a sale: two payments or a share of the next one; a loan does not trigger the share', () => {
  const { c, w } = career(), mine = w.squadOf(c.user.club).slice().sort((a, b) => a.ovr - b.ovr), rich = 'eng-liverpool';
  const offer = (p) => { c.mkt.inbox = [{ id: p.id, from: rich, fee: 100000, w: c.week, until: c.week + 3 }]; };
  const a = mine[5], b = mine[6];
  offer(a); let bal = c.fin.bal; let x = S.answerUserBid(c, w, 0, 'accept', 1); assert.ok(x.ok, x.reason);
  assert.equal(x.fee, 110000); assert.equal(c.fin.bal - bal, 55000); assert.equal(D.dealsTotal(c).due, 55000);
  offer(b); bal = c.fin.bal; x = S.answerUserBid(c, w, 0, 'accept', 2); assert.ok(x.ok, x.reason);
  assert.equal(c.fin.bal - bal, 90000); assert.equal(c.deals.own[b.id], 20);
  assert.equal(D.dealsMoves(c, [{ id: b.id, from: rich, to: 'eng-everton', fee: 5000, t: 'loan' }]).length, 0);
  assert.deepEqual(D.dealsMoves(c, [{ id: b.id, from: rich, to: 'eng-everton', fee: 200000, t: 'buy' }]).map((s) => s.amt), [40000]);
  assert.equal(c.deals.own[b.id], undefined);
  const n = { year: c.year + 1 }; assert.deepEqual(D.dealsNewSeason(n, c.deals), { pay: 0, get: 55000 }); assert.equal(n.deals.due.length, 0);
  void executeTransfer;
});

test('characters: every kind appears, fixed for a player, and they change what he asks', () => {
  const { c, w } = career('eng-liverpool'), n = {};
  for (const p of data.players.players) { const k = K.characterOf(p); n[k] = (n[k] || 0) + 1; }
  for (const k of Object.keys(K.CHARACTERS)) assert.ok(n[k] / data.players.players.length > K.CHARACTERS[k].p * 0.7, `${k} ${n[k]}`);
  assert.ok(K.moodSwing({ id: 'x' }, -1, 'play') === -1);
  const sq = w.squadOf(c.user.club), other = w.squadOf('eng-everton')[0];
  for (const p of sq) assert.ok(Math.abs(moodFactor(c, p) / K.askFactor(p) - 1) < 1e-9);
  assert.equal(moodFactor(c, other), 1);
});

test('captain: the staff choose one who plays, the armband can move, and he softens a defeat', () => {
  const { c, w } = career('eng-liverpool'), a = K.captainOf(c, w); assert.ok(a.auto && a.weight > 0.3);
  const other = w.squadOf(c.user.club).find((p) => p.id !== a.id && !p.loan), m0 = moraleOf(c, a.id);
  assert.ok(K.setCaptain(c, w, other.id).ok); assert.equal(K.captainOf(c, w).id, other.id); assert.ok(moraleOf(c, a.id) < m0);
  assert.equal(K.setCaptain(c, w, 'nobody').ok, false);
  assert.ok(K.captainShare(c, w) >= 0 && K.captainShare(c, w) <= 0.5);
  assert.equal(S.loadCareer(S.serializeCareer(c)).user.cap, other.id);
  K.setCaptain(c, w, null); assert.ok(K.captainOf(c, w).auto);
});
