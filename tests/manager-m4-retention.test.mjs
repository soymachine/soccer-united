// tests/manager-m4-retention.test.mjs — U20 M4-R: pre-Bosman retention of out-of-contract players.
// Before 1995–96 a player whose contract ran out unrenewed stays registered with his last club for one
// season: whoever signs him pays that club a fixed compensation (transfer.js retentionFee).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { careerWorld, emptyPeople, refreshWorld, applyPeople } from '../src/game/manager/people.js';
import * as S from '../src/game/manager/season.js';
import * as T from '../src/game/manager/transfer.js';
import * as M from '../src/game/manager/market.js';
import * as CM from '../src/game/manager/cpu-market.js';
import { expireContracts, releasePlayer, BOSMAN_YEAR } from '../src/game/manager/contracts.js';
import { ageOn } from '../src/game/manager/squad.js';
import { packCareer, unpackCareer } from '../src/game/manager/pack.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager/1990', f), 'utf8'));
const DATA = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const USER = 'eng-liverpool';
const jclone = (o) => JSON.parse(JSON.stringify(o));

/** The 1990–91 season played to the end (no market in the matches: deterministic and quick), as JSON. */
let SEASON1 = null;
function season1() {
  if (!SEASON1) {
    const w = careerWorld(DATA, emptyPeople());
    const c = S.createCareer(w, { clubId: USER, seed: 7 });
    while (!c.finished) { S.simulateUserMatch(c, w, { market: false }); if (c.board.conf < 50) c.board.conf = 50; }
    SEASON1 = JSON.stringify(c);
  }
  const c = JSON.parse(SEASON1);
  return { c, w: careerWorld(DATA, c.people, c.year) };
}
/** 1991–92 before the CPU's summer business: the 1990–91 leavers are retained free agents. */
function summer1991() {
  const { c, w } = season1();
  const { career: n, world: w2 } = S.advanceSeason(c, w, DATA, { market: false });
  return { n, w: w2 };
}
const retainedIds = (c, w) => [...w.playerById.values()].filter((p) => p.free && p.retained).map((p) => p.id);

test('the constants: Bosman in 1995, the tribunal age factors', () => {
  assert.equal(T.MKT.bosmanYear, 1995);
  assert.equal(BOSMAN_YEAR, 1995);
  assert.ok(T.preBosman(1994) && !T.preBosman(1995));
  assert.deepEqual(T.MKT.tribunal.map((x) => x[1]), [1.0, 0.8, 0.55, 0.3]);
});

test('expireContracts marks the leavers rt before 1995 (user and CPU), not from 1995', () => {
  const w = careerWorld(DATA, emptyPeople());
  const pre = emptyPeople();
  const k = expireContracts(pre, w, { year: 1990, userClub: USER, seed: 3 });
  assert.ok(k.left.length > 50 && k.userLeft.length > 0);
  for (const id of k.left) assert.equal(pre.p[id].rt, 1, id);
  for (const id of k.renewed) assert.ok(!pre.p[id].rt, id);
  assert.ok(k.left.some((id) => !k.userLeft.includes(id)), 'CPU leavers too');
  // the season that starts in 1995 is the Bosman season: no mark
  const post = emptyPeople();
  const k2 = expireContracts(post, w, { year: 1994, userClub: USER, seed: 3 });
  assert.ok(k2.left.length > 50);
  for (const id of k2.left) assert.ok(!('rt' in post.p[id]), id);
  // the cut-off is a parameter (default BOSMAN_YEAR)
  const late = emptyPeople();
  expireContracts(late, w, { year: 1994, userClub: USER, seed: 3, bosmanYear: 2000 });
  assert.ok(k2.left.every((id) => late.p[id].rt === 1));
});

test('applyPeople: retained only while free in the season of the mark', () => {
  const w0 = careerWorld(DATA, emptyPeople());
  const id = w0.squadOf('eng-leeds')[0].id;
  const people = { y: 1991, p: { [id]: { club: null, fa: 1991, lc: 'eng-leeds', rt: 1 } }, add: [] };
  const rec = (pp, y) => applyPeople(DATA, pp, y).players.players.find((p) => p.id === id);
  assert.equal(rec(people, 1991).retained, true);
  assert.ok(!rec({ ...people, y: 1992, p: { [id]: { club: null, fa: 1991, lc: 'eng-leeds', rt: 1 } } }, 1992).retained, 'lapsed');
  assert.ok(!rec({ y: 1991, p: { [id]: { club: null, fa: 1991, lc: 'eng-leeds' } }, add: [] }, 1991).retained, 'no mark');
});

test('retentionFee: value × age factor, rounded to 5K (≥ 5K); 0 outside the rule', () => {
  const w = careerWorld(DATA, emptyPeople());
  const base = w.squadOf('eng-leeds')[0];
  const c = { year: 1991, user: { club: USER }, people: { p: { X: { club: null, fa: 1991, lc: 'eng-leeds', rt: 1 } }, add: [] } };
  const at = (age, value) => ({ id: 'X', pos: base.pos, birth: `${1991 - age}-03-01`, value, free: true, club: null, lc: 'eng-leeds', fa: 1991 });
  for (const [age, k] of [[19, 1.0], [23, 1.0], [24, 0.8], [27, 0.8], [28, 0.55], [30, 0.55], [31, 0.3], [35, 0.3]]) {
    assert.equal(ageOn(at(age).birth, 1991), age);
    assert.equal(T.retentionFee(c, w, at(age, 1000000)), Math.round((1e6 * k) / 5000) * 5000, `age ${age}`);
  }
  assert.equal(T.retentionFee(c, w, at(25, 123456)), 100000);   // 98.8K → 100K
  assert.equal(T.retentionFee(c, w, at(33, 2000)), 5000, 'at least 5K');
  // not retained: no mark, a later season (lapsed), from 1995, the last club itself, a vanished club, a player at a club
  assert.equal(T.retentionFee({ ...c, people: { p: { X: { club: null, fa: 1991, lc: 'eng-leeds' } } } }, w, at(25, 1e6)), 0);
  assert.equal(T.retentionFee({ ...c, year: 1992 }, w, at(25, 1e6)), 0, 'fa < c.year: free');
  const c95 = { ...c, year: 1995, people: { p: { X: { club: null, fa: 1995, lc: 'eng-leeds', rt: 1 } } } };
  assert.equal(T.retentionFee(c95, w, at(25, 1e6)), 0, 'Bosman');
  assert.equal(T.retentionFee(c, w, at(25, 1e6), 'eng-leeds'), 0, 'his own club re-signs him for nothing');
  assert.equal(T.retentionFee({ ...c, people: { p: { X: { club: null, fa: 1991, lc: 'xxx-gone', rt: 1 } } } }, w, at(25, 1e6)), 0);
  assert.equal(T.retentionFee(c, w, { ...at(25, 1e6), club: 'eng-leeds', free: false }), 0);
});

test('the retained stance: for sale at the fixed fee, owner = the last club; free again for his old club', () => {
  const { n, w } = summer1991();
  const ids = retainedIds(n, w).filter((id) => w.playerById.get(id).lc !== USER);
  assert.ok(ids.length > 100, `retained ${ids.length}`);
  const p = w.playerById.get(ids[0]);
  const st = T.sellerStance(n, w, p.id);
  const fee = T.retentionFee(n, w, p);
  assert.ok(fee >= 5000);
  assert.deepEqual(st, { forSale: true, asking: fee, min: fee, loanable: false, role: null, free: true, retained: true, owner: p.lc });
  assert.deepEqual(T.sellerStance(n, w, p.id, { buyer: p.lc }), { forSale: true, asking: 0, min: 0, loanable: false, role: null, free: true });
});

test('the user signs a retained free agent: terms directly, the fee paid on completion to the last club', () => {
  const { n, w } = summer1991();
  assert.ok(T.windowAt(n).open, 'week 0: the summer window');
  n.fin.budget.wage = 5e6;
  const fr = M.searchPlayers(n, w, { league: 'free', sort: 'ovr', per: 1000 });
  const row = fr.rows.find((r) => r.retained && r.block == null && r.asking >= 50000);
  assert.ok(row, 'a retained free agent the user can sign');
  assert.equal(row.free, true);
  assert.equal(row.owner, w.playerById.get(row.id).lc);
  assert.equal(row.asking, T.retentionFee(n, w, w.playerById.get(row.id)));
  const ts = M.talkState(n, w, row.id);
  assert.equal(ts.phase, 'terms');
  assert.equal(ts.retained, true);
  assert.equal(ts.owner, row.owner);
  assert.equal(ts.fee, row.asking);
  assert.equal(M.bidFee(n, w, row.id, 100000).reason, 'free', 'no fee talks: the fee is fixed');
  // outside a window: a fee move, blocked (an unretained free agent is not)
  const n2 = jclone(n); n2.week = 20;
  assert.equal(M.talkState(n2, w, row.id).block.terms, 'window');
  assert.equal(M.offerTerms(n2, w, row.id, ts.terms).reason, 'window');
  assert.equal(n2.mkt.neg[row.id], undefined, 'a refused precondition uses no offer');
  const plain = fr.rows.find((r) => r.free && !r.retained && !r.foreign);
  if (plain) assert.notEqual(M.talkState(n2, w, plain.id).block.terms, 'window');
  // the budget: fee + sign-on fee
  const n3 = jclone(n); n3.fin.budget.transfer = row.asking - 5000;
  assert.equal(M.talkState(n3, w, row.id).block.terms, 'budget');
  assert.equal(M.offerTerms(n3, w, row.id, { ...ts.terms, bonus: 0 }).reason, 'budget');
  // the deal
  n.fin.budget.transfer = 10e6;
  const bal0 = n.fin.bal, bud0 = n.fin.budget.transfer, kit0 = T.kittyOf(n, w, row.owner);
  const r = M.offerTerms(n, w, row.id, ts.terms);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.fee, row.asking);
  assert.deepEqual({ from: r.tx.from, to: r.tx.to, fee: r.tx.fee, t: r.tx.t }, { from: row.owner, to: USER, fee: row.asking, t: 'trib' });
  assert.equal(n.fin.bal, bal0 - row.asking - ts.terms.bonus);
  assert.equal(n.fin.budget.transfer, bud0 - row.asking - ts.terms.bonus);
  assert.equal(T.kittyOf(n, w, row.owner), kit0 + row.asking, 'the last club is paid');
  assert.ok(n.fin.log.some((e) => e.k === 'transfer' && e.amt === -row.asking));
  assert.ok(!('rt' in n.people.p[row.id]), 'the mark goes with the signing');
  refreshWorld(w, n.people, n.year);
  const p = w.playerById.get(row.id);
  assert.equal(p.club, USER);
  assert.ok(!p.retained && !p.free);
  assert.equal(n.people.p[row.id].lc, row.owner, 'the overlay keeps his last club');
});

test("a CPU club signs the user's out-of-contract player: the user gets the fee, the budget share and the news", () => {
  const { n, w } = summer1991();
  const mine = retainedIds(n, w).filter((id) => w.playerById.get(id).lc === USER);
  assert.ok(mine.length > 0, 'the user has retained leavers');
  for (const id of n.report.left) if (w.playerById.get(id)?.free) assert.ok(w.playerById.get(id).retained, id);
  const bal0 = n.fin.bal, bud0 = n.fin.budget.transfer;
  const r = CM.cpuSummerOpening(n, w);
  const paid = r.moves.filter((t) => t.t === 'trib' && t.from === USER);
  assert.ok(paid.length > 0, 'some of them are signed');
  const sum = paid.reduce((a, t) => a + t.fee, 0);
  assert.equal(n.fin.bal, bal0 + sum);
  const bud = paid.reduce((b, t) => Math.round(b + T.MKT.saleShare * t.fee), bud0);   // creditSale, one sale at a time
  assert.equal(n.fin.budget.transfer, bud);
  for (const t of paid) assert.ok(n.fin.log.some((e) => e.k === 'transfer' && e.amt === t.fee));
  // the news (≤ 52 chars) come first
  assert.ok(r.news.length >= Math.min(paid.length, 1));
  for (let i = 0; i < paid.length; i++) {
    assert.match(r.news[i], / PAY \S+ FOR /);
    assert.ok(r.news[i].length <= 52);
  }
  // every CPU tribunal fee went from the buyer's kitty to the last club
  const all = r.moves.filter((t) => t.t === 'trib');
  assert.ok(all.length > 50, `tribunal moves ${all.length}`);
  for (const t of all) { assert.ok(t.fee >= 5000 && t.from && t.from !== t.to); }
  refreshWorld(w, n.people, n.year);
  for (const t of paid) assert.equal(w.playerById.get(t.id).club, t.to);
});

test('released players are not retained; CPU releases neither', () => {
  const { n, w } = summer1991();
  const p = w.squadOf(USER).filter((q) => !q.loan).sort((a, b) => a.ovr - b.ovr)[0];
  n.people.p[p.id] = { ...(n.people.p[p.id] || {}), rt: 1 };   // even a stale mark goes
  const r = releasePlayer(n, w, p.id);
  assert.equal(r.ok, true);
  assert.ok(!('rt' in n.people.p[p.id]));
  refreshWorld(w, n.people, n.year);
  const q = w.playerById.get(p.id);
  assert.ok(q.free && !q.retained);
  assert.equal(T.retentionFee(n, w, q), 0);
  assert.deepEqual(T.sellerStance(n, w, p.id), { forSale: true, asking: 0, min: 0, loanable: false, role: null, free: true });
  // the CPU's own releases (trimSquad) are plain free agents too
  const o = CM.cpuSummerOpening(n, w);
  for (const id of o.released) assert.ok(!('rt' in n.people.p[id]), id);
});

test('retention lapses after the season: unsigned, he is a plain free agent; the marks are renewed each summer', () => {
  const { n, w } = summer1991();
  const ids = retainedIds(n, w).filter((id) => (ageOn(w.playerById.get(id).birth, 1992) ?? 99) < 30);
  assert.ok(ids.length > 20);
  // nobody signs anyone here (no market in the matches, no summer opening): play 1991–92 and advance
  while (!n.finished) { S.simulateUserMatch(n, w, { market: false }); if (n.board.conf < 50) n.board.conf = 50; }
  const { career: n2, world: w2 } = S.advanceSeason(n, w, DATA, { market: false });
  assert.equal(n2.year, 1992);
  const still = ids.filter((id) => w2.playerById.get(id)?.free);
  assert.ok(still.length > 10, `still free ${still.length}`);
  for (const id of still) {
    const p = w2.playerById.get(id);
    assert.equal(p.fa, 1991);
    assert.ok(!p.retained, id);
    assert.ok(!('rt' in n2.people.p[id]), 'last summer\'s mark is dropped');
    assert.equal(T.retentionFee(n2, w2, p), 0);
  }
  // this summer's leavers carry the mark (fa = 1992)
  const marks = Object.entries(n2.people.p).filter(([, e]) => e.rt);
  assert.ok(marks.length > 100);
  for (const [, e] of marks) assert.equal(e.fa, 1992);
});

test('the mark survives a save round trip (pack.js keeps unknown entry fields)', () => {
  const { n } = summer1991();
  const marked = Object.keys(n.people.p).filter((id) => n.people.p[id].rt);
  assert.ok(marked.length > 100);
  const u = unpackCareer(JSON.parse(JSON.stringify(packCareer(n))));
  for (const id of marked) assert.deepStrictEqual(u.people.p[id], n.people.p[id]);
  const w1 = careerWorld(DATA, u.people, u.year), w0 = careerWorld(DATA, n.people, n.year);
  for (const id of marked) assert.equal(w1.playerById.get(id).retained, w0.playerById.get(id).retained);
});
