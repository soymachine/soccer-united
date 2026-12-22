// U62: the club's business (business.js): sponsors, TV, tickets, ground, bank, living reputation.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as S from '../src/game/manager/season.js';
import * as B from '../src/game/manager/business.js';
import { careerWorld } from '../src/game/manager/people.js';
import { stadium } from '../src/game/manager/finance.js';
import { tvFactor } from '../src/game/manager/events.js';

const rd = (f) => JSON.parse(fs.readFileSync(new URL(`../data/manager/1990/${f}`, import.meta.url)));
const D = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const start = (clubId = 'eng-coventry', seed = 7) => { const c = S.createCareer(careerWorld(D, null), { clubId, seed }); return { c, w: S.prepareCareer(c, D) }; };
const step = (c, w) => { S.simulateUserMatch(c, w); while (S.nextUserFixture(c)?.cup) S.simulateUserMatch(c, w); };   // U64: a matchday, then the cup ties due
const play = (c, w, n) => { for (let i = 0; i < n && !c.finished; i++) step(c, w); };
const adds = (f) => assert.equal(f.bal, f.season.start + f.season.in - f.season.out);

test('a new career has offers; the board signs by itself later; books add up', () => {
  const { c, w } = start();
  assert.equal(c.biz.offers.shirt.length, 3); assert.equal(c.biz.offers.kit.length, 2);
  assert.deepEqual(B.bizPending(c), ['shirt', 'kit', 'boards']);
  play(c, w, 2); assert.equal(c.biz.shirt, null);
  play(c, w, 1); assert.equal(c.biz.shirt.kind, 'safe'); assert.ok(c.biz.kit);
  play(c, w, 5); assert.deepEqual(B.bizPending(c), []);
  assert.equal(new Set(c.biz.boards.map((x) => x.b)).size, 3);
  adds(c.fin);
});

test('signing: advance paid once, an offer cannot be signed twice, BOARD DECIDES signs all', () => {
  const { c, w } = start(); const b0 = c.fin.bal, o = c.biz.offers.shirt[2];
  assert.ok(B.signSponsor(c, 'shirt', 2).ok); assert.equal(c.fin.bal, b0 + o.sign);
  assert.equal(B.signSponsor(c, 'shirt', 0).ok, false);
  B.setAuto(c, w, true);
  assert.ok(c.biz.kit && c.biz.boards.every(Boolean)); assert.equal(c.biz.shirt.kind, 'long'); adds(c.fin);
});

test('results deal: paid at the season end exactly when the place is reached', () => {
  for (const goal of [1, 24]) {
    const { c, w } = start(); B.signSponsor(c, 'shirt', 1); c.biz.shirt.goal = goal;
    const bonus = c.biz.shirt.bonus; let safe = 0;
    while (!c.finished && safe++ < 60) { step(c, w); c.board.conf = 60; }
    const got = c.fin.log.filter((e) => e.k === 'sponsor' && e.amt === bonus).length;
    assert.equal(got, c.summary.user.pos <= goal ? 1 : 0); adds(c.fin);
  }
});

test('TV: chosen before the first match only; per-match pays on TV days; it grows in the nineties', () => {
  const { c, w } = start('eng-liverpool'); assert.ok(B.setTv(c, 'match'));
  const tv = [], on = [];
  for (let i = 0; i < 12; i++) { const f = S.nextUserFixture(c); on.push(B.onTv(c, w, f)); const t0 = c.fin.season.tv; step(c, w); tv.push(c.fin.season.tv - t0); }
  assert.ok(on.includes(true) && on.includes(false));
  const lo = Math.max(...tv.filter((_, i) => !on[i])), hi = Math.min(...tv.filter((_, i) => on[i]));
  assert.ok(hi > lo); assert.equal(B.setTv(c, 'share'), false);
  assert.equal(tvFactor(1990, 'ENG'), 1); assert.ok(tvFactor(1992, 'ENG') > 1.3);
});

test('tickets: a dearer ticket brings fewer people; supporters react', () => {
  const { c, w } = start(); const f = S.userFixtures(c).find((x) => x.home === c.user.club);
  const g = [0, 1, 2].map((i) => { B.setTicket(c, i); return B.homeGate(c, w, f); });
  assert.ok(g[0].att > g[1].att && g[1].att > g[2].att);
  B.setTicket(c, 2); const a = start(); play(c, w, 10); play(a.c, a.w, 10);
  assert.ok(c.biz.fans < a.c.biz.fans);
});

test('stadium: works close seats, then the stand opens; limits hold', () => {
  const { c, w } = start('eng-liverpool'); c.fin.bal += 2e7; c.fin.season.in += 2e7;
  const o = B.buildOptions(c, w)[0], b0 = c.fin.bal, g0 = B.groundNow(c, w);
  assert.ok(B.buildStand(c, w, 0).ok); assert.equal(c.fin.bal, b0 - o.cost);
  assert.ok(B.groundNow(c, w).cap < g0.cap); assert.equal(B.buildStand(c, w, 0).reason, 'work');
  play(c, w, o.len); assert.equal(B.groundNow(c, w).cap, g0.cap + o.seats); adds(c.fin);
  c.biz.seats = Math.round(0.4 * g0.base); assert.equal(B.buildOptions(c, w)[2].why, 'max');
});

test('bank: instalments pay the loan off exactly; early payoff is cheaper; no loan over the limit', () => {
  const { c, w } = start(); const q = B.loanQuote(c, w, 2, 0), t0 = c.fin.budget.transfer;
  assert.ok(B.takeLoan(c, w, 2, 0).ok); assert.ok(c.fin.budget.transfer > t0);
  assert.equal(B.loanQuote(c, w, 2, 0).ok, false);
  const c2 = JSON.parse(JSON.stringify(c)); assert.ok(B.payoffOf(c2.biz.loans[0]) < q.amt + q.int);
  let paid = 0; c.board.conf = 90;
  while (!c.finished) { step(c, w); c.board.conf = 90; for (const e of c.fin.log) { if (e.md !== c.md) break; if (e.k === 'loanpay') paid -= e.amt; } }
  assert.equal(c.biz.loans.length, 0); assert.ok(Math.abs(paid - (q.amt + q.int)) <= q.n, `${paid} ${q.amt + q.int}`); adds(c.fin);
});

test('debt crisis: interest, frozen transfers, players listed; it ends with the debt', () => {
  const { c, w } = start(); const cut = c.fin.bal + 3e6; c.fin.bal -= cut; c.fin.season.out += cut;
  for (let i = 0; i < 10; i++) { c.board.conf = 90; step(c, w); }
  assert.ok(c.biz.frozen && c.fin.budget.transfer === 0); assert.ok(c.fin.log.some((e) => e.k === 'interest'));
  assert.ok(Object.keys(c.mkt.listed).length >= 2); assert.equal(B.loanQuote(c, w, 0, 0).ok, false);
  c.fin.bal += 1e7; c.fin.season.in += 1e7; step(c, w);
  assert.equal(c.biz.frozen, 0); assert.ok(c.fin.budget.transfer > 0); adds(c.fin);
});

test('seasons: contracts and works carry over, reputation moves for every club, the ground does not', () => {
  let { c, w } = start('eng-liverpool'); B.signSponsor(c, 'shirt', 2); B.signSponsor(c, 'kit', 0);
  const cap = stadium(w.clubById.get('eng-liverpool'), w).cap;
  while (!c.finished) { step(c, w); c.board.conf = 80; }
  const r = S.advanceSeason(c, w, D); c = r.career; w = r.world;
  assert.equal(c.biz.shirt.kind, 'long'); assert.ok(c.biz.kit); assert.deepEqual(c.biz.boards, [null, null, null]); assert.ok(!c.biz.offers.shirt);
  const ch = Object.keys(c.people.rep); assert.ok(ch.length > 60);
  for (const cl of w.clubById.values()) assert.ok(cl.reputation >= 1 && cl.reputation <= 10);
  assert.equal(stadium(w.clubById.get('eng-liverpool'), w).cap, cap);
  // save + load at this point keeps everything and plays on the same
  const c2 = S.loadCareer(S.serializeCareer(c)), w2 = S.prepareCareer(c2, D);
  assert.deepEqual(c2.biz, JSON.parse(JSON.stringify(c.biz))); assert.deepEqual(c2.people.rep, c.people.rep);
  play(c, w, 9); play(c2, w2, 9);
  assert.equal(S.serializeCareer(c2), S.serializeCareer(c));
});

test('an older save in mid-season gets a business with everything signed', () => {
  const { c, w } = start(); play(c, w, 6); delete c.biz;
  const c2 = S.loadCareer(S.serializeCareer(c)); S.prepareCareer(c2, D);
  assert.ok(c2.biz.shirt && c2.biz.kit && c2.biz.boards.every(Boolean)); assert.equal(c2.fin.bal, c.fin.bal);
});
