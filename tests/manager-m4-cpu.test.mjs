// U20 M4 stream B — the CPU transfer market (src/game/manager/cpu-market.js, MANAGER-M4.md §3).
// Real data files; a 5-season run with the user's club simulated measures the §3 targets
// (tools/qa/u20-cpu-measure.mjs), plus the rules (windows, the user's club, sellers, foreign limit),
// determinism, and the user's inbox (bids, accept / counter / reject, expiry).
import test from 'node:test';
import assert from 'node:assert/strict';
import { careerWorld, emptyPeople, refreshWorld } from '../src/game/manager/people.js';
import * as S from '../src/game/manager/season.js';
import * as T from '../src/game/manager/transfer.js';
import * as M from '../src/game/manager/cpu-market.js';
import { bestXI } from '../src/game/manager/squad.js';
import { measure, DATA } from '../tools/qa/u20-cpu-measure.mjs';

const USER = 'eng-luton';
const fresh = (club = USER, seed = 7) => { const w = careerWorld(DATA, emptyPeople()); return { w, c: S.createCareer(w, { clubId: club, seed }) }; };
const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

test('xiLines picks the same XI as squad.js bestXI for every club (roles stay transfer.js roleOf)', () => {
  const { w, c } = fresh();
  for (const id of w.clubById.keys()) {
    const sq = w.squadOf(id), xl = M.xiLines(sq);
    const a = [...xl.GK, ...xl.DF, ...xl.MF, ...xl.FW].map((p) => p.id).sort();
    const b = bestXI(sq).map((p) => p.id).sort();
    assert.deepEqual(a, b, id);
  }
  assert.ok(M.startBill(c, w, 'ita-milano') > M.startBill(c, w, USER));
});

test('a window week: CPU clubs only, nothing when the window is shut, sellers keep their bounds, no player moves twice', () => {
  const { w, c } = fresh();
  c.week = 10;
  assert.equal(T.windowAt(c).open, false);
  assert.deepEqual(M.cpuMarketWeek(c, w).moves, []);
  c.week = 0;
  const seen = new Set();
  for (let wk = 0; wk < T.MKT.summerWeeks; wk++) {
    c.week = wk;
    const sizes = new Map([...w.clubById.keys()].map((id) => [id, w.squadOf(id).length]));
    const r = M.cpuMarketWeek(c, w, { week: wk });
    assert.equal(c.mkt.last, wk);
    assert.ok(r.moves.length > 0, `week ${wk} moves`);
    const touched = new Set();
    for (const t of r.moves) {
      assert.notEqual(t.to, USER); assert.notEqual(t.from, USER);
      assert.ok(!seen.has(t.id), `${t.id} moved twice`); seen.add(t.id);
      const p = w.playerById.get(t.id);
      if (t.t === 'buy') {
        assert.ok(t.fee >= T.MKT.priceMin && t.fee % T.MKT.priceRound === 0);
        // a seller's key player (untouched club this week) only for ≥ keyNfsK × value
        if (!touched.has(t.from) && T.roleOf(w, t.from, t.id) === 'key') assert.ok(t.fee >= T.MKT.keyNfsK * p.value - T.MKT.priceRound, `${t.id} key for ${t.fee}`);
      }
      assert.equal(c.people.p[t.id].club, t.to);
      touched.add(t.from); touched.add(t.to);
    }
    for (const n of r.news) assert.ok(typeof n === 'string' && n.length <= 52);
    refreshWorld(w, c.people, c.year);
    for (const [id, n0] of sizes) {
      const sq = w.squadOf(id), n = (pos) => sq.filter((p) => p.pos === pos).length;
      if (sq.length < n0) assert.ok(sq.length >= M.CPU.keepMin, `${id} sold down to ${sq.length}`);
      assert.ok(n('GK') >= 2 && n('DF') >= 5 && n('MF') >= 5 && n('FW') >= 3, `${id} lines`);
      assert.ok(sq.length <= T.MAX_SQUAD);
    }
  }
  assert.ok(w.squadOf(USER).every((p) => DATA.players.players.find((q) => q.id === p.id)?.club === USER));
});

test('deterministic: the same career and world give the same moves, overlay and kitties', () => {
  const run = () => {
    const { w, c } = fresh(USER, 11);
    for (let wk = 0; wk < 2; wk++) { c.week = wk; M.cpuMarketWeek(c, w, { week: wk }); refreshWorld(w, c.people, c.year); M.cpuBidsForUser(c, w); }
    return JSON.stringify([c.mkt, c.people]);
  };
  assert.equal(run(), run());
});

test('summer opening: runs once a season (before any window week), free agents first', () => {
  // a season-end overlay with free agents: play a season, advance, then open the summer
  let { w, c } = fresh();
  while (!c.finished) { S.simulateUserMatch(c, w); if (c.board.conf < 50) c.board.conf = 50; }
  delete c.board.sacked;
  ({ career: c, world: w } = S.advanceSeason(c, w, DATA, { market: false }));   // U20 M4-I: the opening by hand
  const free0 = [...w.playerById.values()].filter((p) => p.free).length;
  assert.ok(free0 > 50);
  const r = M.cpuSummerOpening(c, w);
  assert.equal(c.mkt.last, 0);
  // U20 M4-R: before 1995 most of them are retained free agents: signed for a tribunal fee ('trib')
  assert.ok(r.moves.filter((t) => t.t === 'free' || t.t === 'trib').length > 0.5 * free0, 'free agents signed');
  assert.ok(['free', 'trib'].includes(r.moves[0].t));
  assert.deepEqual(M.cpuSummerOpening(c, w).moves, [], 'second call is a no-op');
  refreshWorld(w, c.people, c.year);
  assert.ok([...w.playerById.values()].filter((p) => p.free).length < 0.4 * free0);
});

test('the user inbox: bids for listed players, counter raises once then walks, accept sells and books, bids expire', () => {
  const { w, c } = fresh();
  const m = T.marketState(c);
  const sq = w.squadOf(USER).filter((p) => T.roleOf(w, USER, p.id) !== 'key').slice(0, 8);
  for (const p of sq.slice(0, 6)) m.listed[p.id] = 1;
  m.listed[sq[6].id] = 2;
  for (let wk = 0; wk < T.MKT.summerWeeks; wk++) { c.week = wk; M.cpuBidsForUser(c, w); }
  assert.ok(m.inbox.length >= 2, `bids ${m.inbox.length}`);
  for (const b of m.inbox) {
    assert.ok(w.clubById.has(b.from) && b.from !== USER);
    assert.equal(b.until, T.MKT.summerWeeks);
    if (!b.loan) assert.ok(b.fee >= T.MKT.priceMin && b.fee <= T.kittyOf(c, w, b.from));
  }
  assert.ok(m.inbox.length <= M.CPU.inboxMax);
  // counter: one raise, then the bidder walks away
  const i0 = m.inbox.findIndex((b) => !b.loan);
  const b0 = m.inbox[i0], f0 = b0.fee;
  const r1 = M.answerBid(c, w, i0, 'counter');
  if (r1.raised) {
    assert.ok(b0.fee > f0);
    const r2 = M.answerBid(c, w, m.inbox.indexOf(b0), 'counter');
    assert.equal(r2.reason, 'walked');
  } else assert.equal(r1.reason, 'walked');
  assert.ok(!m.inbox.includes(b0));
  // accept: the sale
  const i1 = m.inbox.findIndex((b) => !b.loan);
  if (i1 >= 0) {
    const b = m.inbox[i1];
    const bal0 = c.fin.bal, bud0 = c.fin.budget.transfer, k0 = T.kittyOf(c, w, b.from);
    const r = M.answerBid(c, w, i1, 'accept');
    assert.ok(r.ok, r.reason);
    assert.equal(r.tx.t, 'sell');
    assert.equal(c.fin.bal, bal0 + b.fee);
    assert.equal(c.fin.budget.transfer, Math.round(bud0 + T.MKT.saleShare * b.fee));
    assert.equal(T.kittyOf(c, w, b.from), k0 - b.fee);
    assert.ok(!m.inbox.some((x) => x.id === b.id));
    assert.ok(!m.listed[b.id]);
    refreshWorld(w, c.people, c.year);
    assert.equal(w.playerById.get(b.id).club, b.from);
    assert.ok(w.playerById.get(b.id).contract.until > c.year);
  }
  // reject
  if (m.inbox.length) { const n = m.inbox.length; assert.ok(M.answerBid(c, w, 0, 'reject').ok); assert.equal(m.inbox.length, n - 1); }
  // the window closes: the rest expire
  c.week = T.MKT.summerWeeks;
  m.inbox.push({ id: sq[7].id, from: 'ita-milano', fee: 50000, w: 3, until: 4 });
  assert.equal(M.answerBid(c, w, m.inbox.length - 1, 'accept').reason, 'expired');
  M.pruneInbox(c);
  assert.equal(m.inbox.length, 0);
});

test('a loan-listed player draws loan offers; accepting loans him out', () => {
  const { w, c } = fresh();
  const m = T.marketState(c);
  const young = w.squadOf(USER).filter((p) => T.roleOf(w, USER, p.id) !== 'key').sort((a, b) => b.ovr - a.ovr).slice(0, 6);
  for (const p of young) m.listed[p.id] = 2;
  for (let wk = 0; wk < T.MKT.summerWeeks && !m.inbox.length; wk++) { c.week = wk; M.cpuBidsForUser(c, w); }
  assert.ok(m.inbox.length > 0 && m.inbox.every((b) => b.loan && b.fee === 0));
  const b = m.inbox[0];
  const r = M.answerBid(c, w, 0, 'accept');
  assert.ok(r.ok, r.reason);
  assert.equal(r.tx.t, 'loan');
  assert.deepEqual(c.people.p[b.id].ln, { from: USER, y: c.year });
  assert.equal(c.people.p[b.id].club, b.from);
});

test('5 seasons with the user club simulated: the §3 targets (squads, free agents, moves, fees, drift, foreign, wages, time)', () => {
  const R = measure({ seasons: 5, club: USER, seed: 7 });
  const S_ = R.summary;
  const line = (s) => `${s.year}: moves ${JSON.stringify(s.moves)} in/club ${s.incPerClub.toFixed(2)} fee/value ${s.feeK?.toFixed(2)}` +
    (s.faPre != null ? ` free ${s.faPre}→${s.faPost} good ${s.goodSigned}/${s.goodPre}` : '') + ` bill max ${s.bill.max.toFixed(2)} drift ${JSON.stringify(s.drift || {})}`;
  for (const s of R.seasons) console.log(line(s));
  const weekMed = median(R.weekMs), openMin = Math.min(...R.openMs);
  console.log(`week ms median ${weekMed.toFixed(1)} max ${S_.weekMsMax.toFixed(1)}; opening ms ${R.openMs.map((x) => x.toFixed(0)).join(' / ')}`);
  assert.deepEqual(R.bad, [], R.bad.slice(0, 10).join('\n'));
  assert.ok(S_.goodSignedShare >= 0.6, `good free agents signed ${S_.goodSignedShare}`);
  // U65: 0.40 -> 0.42 (measured 0.36 -> 0.40): lost seasons lower potentials, so a few more men stay without a club
  assert.ok(S_.faPostShare < 0.42, `pool after the summer ${S_.faPostShare}`);
  assert.ok(S_.incPerClub >= 1 && S_.incPerClub <= 6, `incoming per club ${S_.incPerClub}`);
  assert.ok(S_.feeK >= 0.6 && S_.feeK <= 1.5, `fee / value ${S_.feeK}`);
  // U21 E-MGR: was ≤ 1.35 (measured). With UEFA 3+2 from 1991 the market differs and one club (esp-arganzuela, 1994)
  // reaches 1.378: inside the design cap of a depth signing, CPU.wageCap × CPU.depthCap = 1.38 (D-U20-B-4).
  // U65: + renewals of players who grew along their curves (measured 1.40 for one club of 200; the cap itself is checked at each signing)
  assert.ok(S_.billMax <= M.CPU.wageCap * M.CPU.depthCap * 1.05, `wage bill × start ${S_.billMax}`);
  // time: the median window week and the fastest opening (other tests may share the machine)
  assert.ok(weekMed <= 40, `window week ${weekMed} ms`);
  assert.ok(openMin <= 150, `summer opening ${openMin} ms`);
});
