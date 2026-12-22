// U19 M3 stream F — club finances (manager/finance.js) and the board (manager/board.js).
// node --test, no frameworks. Real data (data/manager/1990); seasons played with season.js
// (simulateUserMatch / recordUserResult) and the F functions called on the user's fixtures the
// way the integration will (nextUserFixture before, the league result after).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { indexWorld } from '../src/game/manager/squad.js';
import * as S from '../src/game/manager/season.js';
import * as F from '../src/game/manager/finance.js';
import * as B from '../src/game/manager/board.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager/1990', f), 'utf8'));
const DATA = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const W = indexWorld(DATA);
const CLUBS = DATA.clubs.clubs;
const tierOf = (club) => W.leagueById.get(club.league).tier;

function newCareer(clubId, seed) {
  const c = S.createCareer(W, { clubId, seed });
  F.initFinance(c, W);
  B.initBoard(c, W);
  return c;
}
/** One user matchday: play (sim or forced result), then finance + board as the integration will. */
function step(c, force = null) {
  const f = S.nextUserFixture(c);
  // U19 M3-I: season.js now books the ledger and moves the board itself (career v2); these tests
  // keep driving finance.js / board.js by hand, so the integration is kept out of this matchday
  const fin = c.fin, board = c.board;
  delete c.fin; delete c.board;
  if (force) {
    const mine = force === 'L' ? 0 : force === 'W' ? 3 : 1, theirs = force === 'L' ? 3 : force === 'W' ? 0 : 1;
    S.recordUserResult(c, W, { score: f.userSide ? [theirs, mine] : [mine, theirs], scorers: [] });
  } else S.simulateUserMatch(c, W);
  c.fin = fin; c.board = board;
  const res = S.leagueOf(c, f.league).res[f.round][f.k];
  F.book(c, F.matchdayLedger(c, W, f, res));
  return { f, res, board: B.boardAfterMatch(c, W, { fixture: f, res }) };
}
/** `full`: play on after a sacking (ledger checks); else the season stops at the sacking. */
function playSeason(clubId, seed, force = null, full = false) {
  const c = newCareer(clubId, seed);
  while (!c.finished && (full || !c.board.sacked)) step(c, force);
  if (c.finished) {
    F.book(c, F.seasonEndLedger(c, W, c.summary));
    c.verdict = B.boardSeasonEnd(c, W, c.summary);
  }
  return c;
}
const ledgerOk = (f) => f.bal === f.season.start + f.season.in - f.season.out;

// ---------------------------------------------------------------------------
test('stadium: sane capacities for all 200 clubs, stable, rising with reputation', () => {
  assert.equal(CLUBS.length, 200);
  const byRep = new Map();
  for (const club of CLUBS) {
    const { cap } = F.stadium(club, W);
    assert.equal(F.stadium(club, W).cap, cap, 'stable');
    assert.ok(Number.isInteger(cap) && cap >= 6000 && cap <= 100000, `${club.id} ${cap}`);
    if (tierOf(club) > 1) assert.ok(cap >= 8000 && cap <= 24000, `second division ${club.id} ${cap}`);
    else {
      if (club.reputation === 10) assert.ok(cap >= 80000 && cap <= 100000, `rep 10 ${club.id} ${cap}`);
      if (club.reputation === 5) assert.ok(cap >= 25000 && cap <= 40000, `rep 5 ${club.id} ${cap}`);
      const k = club.reputation;
      byRep.set(k, [...(byRep.get(k) || []), cap]);
    }
  }
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const reps = [...byRep.keys()].sort((a, b) => a - b);
  for (let i = 1; i < reps.length; i++) assert.ok(mean(byRep.get(reps[i])) > mean(byRep.get(reps[i - 1])), `mean cap rises at rep ${reps[i]}`);
});

test('fmtMoney and ticket prices', () => {
  assert.equal(F.fmtMoney(850000), '850K');
  assert.equal(F.fmtMoney(1250000), '1.25M');
  assert.equal(F.fmtMoney(-40000), '-40K');
  assert.equal(F.fmtMoney(2000000), '2M');
  assert.equal(F.fmtMoney(999700), '1M');
  assert.equal(F.fmtMoney(0), '0');
  const big = CLUBS.find((x) => x.id === 'eng-london'), small = CLUBS.find((x) => x.id === 'eng-derby');
  const L1 = W.leagueById.get('eng1'), L2 = W.leagueById.get('eng2');
  assert.ok(F.ticketPrice(L1, big) > F.ticketPrice(L1, small));
  assert.ok(F.ticketPrice(L1, small) > F.ticketPrice(L2, small));
});

test('attendance: within 15–100 % of capacity; bigger visitor / better form / better position → not fewer', () => {
  const c = newCareer('esp-burgos', 4);
  for (let i = 0; i < 12; i++) step(c);
  const l = S.leagueOf(c, 'esp1');
  for (let r = 0; r < l.rounds.length; r++) for (let k = 0; k < l.rounds[r].length; k++) {
    const [x, y] = l.rounds[r][k];
    const fx = { id: `esp1:${r}:${k}`, league: 'esp1', round: r, home: l.clubs[x], away: l.clubs[y] };
    const a = F.attendance(c, W, fx);
    assert.ok(a.att >= 0.15 * a.cap - 10 && a.att <= a.cap, `${fx.id} ${a.att}/${a.cap}`);
    assert.deepEqual(F.attendance(c, W, fx), a, 'deterministic');
  }
  const fx = { id: 'esp1:20:0', league: 'esp1', round: 20, home: 'esp-burgos', away: 'esp-tenerife' };
  const at = (ctx) => F.attendance(c, W, fx, { noise: false, tension: false, posDiff: 0, form: 0.5, visitorRep: 5, ...ctx }).att;
  for (let v = 1; v < 10; v++) assert.ok(at({ visitorRep: v + 1 }) >= at({ visitorRep: v }), `visitor ${v}`);
  for (let i = 0; i < 5; i++) assert.ok(at({ form: (i + 1) / 5 }) >= at({ form: i / 5 }), `form ${i}`);
  for (let d = -10; d < 10; d++) assert.ok(at({ posDiff: d + 1 }) >= at({ posDiff: d }), `pos ${d}`);
  assert.ok(at({ tension: true }) >= at({ tension: false }));
  assert.ok(at({ visitorRep: 10, form: 1 }) > at({ visitorRep: 1, form: 0 }), 'the effects are real');
  // the real visitor: a big club draws more than a small one (same home club, same round, no noise)
  const vs = (away) => F.attendance(c, W, { ...fx, away }, { noise: false }).att;
  assert.ok(vs('esp-barcelona') >= vs('esp-castellon'));
});

test('a full season for big, mid, weak and second-division clubs: consistent ledgers', () => {
  const clubs = ['eng-london', 'ita-milano', 'esp-valladolid', 'ger-wattenscheid', 'eng-derby', 'fra-ajaccio', 'ita-cremona'];
  for (const id of clubs) for (const seed of [1, 7]) {
    const c = playSeason(id, seed, null, true);
    const f = c.fin, s = f.season;
    assert.ok(ledgerOk(f), `${id}: bal = start + in − out`);
    assert.equal(s.in - s.out, s.gate + s.tv + s.prize + s.comm + s.wages + s.other, `${id}: fields sum to the net`);
    const R = S.leagueOf(c, c.user.league).rounds.length;
    const homes = S.leagueOf(c, c.user.league).rounds.filter((r) => r.some(([x]) => S.leagueOf(c, c.user.league).clubs[x] === id)).length;
    assert.ok(s.gate > 0 && s.tv > 0 && s.comm > 0 && s.prize > 0 && s.wages < 0 && s.other < 0, id);
    // wages: R instalments of 12·bill / R
    assert.ok(Math.abs(-s.wages - 12 * F.wageBill(c, W)) <= R, `${id} wages ${s.wages}`);
    assert.equal(f.log.length, Math.min(60, homes + 4 * R + (c.summary.user.promoted || c.summary.user.relegated ? 2 : 1)));
    assert.ok(f.log.every((e) => Number.isInteger(e.amt) && e.amt !== 0));
    assert.ok(['delighted', 'pleased', 'satisfied', 'disappointed', 'sacked'].includes(c.verdict?.verdict), id);
  }
});

test('calibration (all 200 clubs, seed 1; mid / big / second division over several seeds)', () => {
  const rows = [];
  for (const club of CLUBS) {
    const c = playSeason(club.id, 1, null, true);
    const s = c.fin.season;
    rows.push({ id: club.id, t: tierOf(club), rep: club.reputation, pct: (s.in - s.out) / s.in, wr: -s.wages / s.in });
  }
  const under = rows.filter((r) => r.wr < 0.75).length;
  assert.ok(under / rows.length >= 0.85, `wage bill < 75 % of income for most clubs: ${under}/${rows.length}`);
  const med = (a) => { const b = a.slice().sort((x, y) => x - y); return b[Math.floor((b.length - 1) / 2)]; };
  const mid = [], big = [], t2 = [];
  for (const club of CLUBS) for (const seed of [2, 3]) {
    const isMid = tierOf(club) === 1 && club.reputation >= 5 && club.reputation <= 6, isBig = tierOf(club) === 1 && club.reputation >= 9;
    const isT2 = tierOf(club) === 2 && seed === 2;
    if (!isMid && !isBig && !isT2) continue;
    const c = playSeason(club.id, seed, null, true);
    const s = c.fin.season, pct = (s.in - s.out) / s.in;
    (isMid ? mid : isBig ? big : t2).push(pct);
  }
  const midIn = mid.filter((p) => Math.abs(p) <= 0.15).length;
  assert.ok(Math.abs(med(mid)) <= 0.15 && midIn / mid.length >= 0.6, `mid-table break-even ±15 %: median ${med(mid)}, ${midIn}/${mid.length}`);
  assert.ok(big.every((p) => p > 0), `big clubs profit: ${big.map((p) => p.toFixed(2))}`);
  assert.ok(Math.abs(med(t2)) <= 0.1, `second division close: median ${med(t2)}`);
});

test('budgets and starting balance', () => {
  const big = newCareer('ita-milano', 1), small = newCareer('ger-meppen', 1);
  assert.ok(big.fin.bal >= 2000000 && big.fin.bal <= 5000000, `big ${big.fin.bal}`);
  assert.ok(small.fin.bal >= 100000 && small.fin.bal <= 600000, `small ${small.fin.bal}`);
  for (const c of [big, small]) {
    assert.ok(c.fin.budget.wage >= F.wageBill(c, W), 'the board never budgets below the current wage bill');
    assert.ok(c.fin.budget.transfer >= 0);
    const nb = B.newSeasonBoard(c, W);
    assert.equal(nb.goal, c.board.goal);
    assert.deepEqual(nb.budget, F.seasonBudget(c, W));
  }
  // carry-over: the balance and the history continue
  const c = playSeason('esp-valladolid', 2);
  // U19 M3-I: nextSeason refuses a sacked career (this one is, by the hand-driven board); the
  // carry-over is about the money only
  const n = S.nextSeason({ ...c, board: null }, W);
  F.initFinance(n, W, { carryFrom: c.fin });
  assert.equal(n.fin.bal, c.fin.bal);
  assert.deepEqual(n.fin.hist.at(-1), { season: c.season, in: c.fin.season.in, out: c.fin.season.out, bal: c.fin.bal });
  assert.equal(n.fin.season.in, 0);
});

// ---------------------------------------------------------------------------
test('board: goal is the M2 rule in a first division; weak second-division clubs get "safe"', () => {
  for (const id of ['eng-london', 'eng-luton', 'esp-burgos', 'ita-pisa', 'ger-berlin', 'fra-ajaccio']) {
    const c = newCareer(id, 1);
    assert.equal(c.board.goal, c.user.goal, id);
    assert.equal(c.board.conf, B.BOARD.startConf);
  }
  const goals = W.leagueById.get('eng2').clubs.map((id) => newCareer(id, 1).board.goal);
  assert.equal(goals.filter((g) => g === 'up').length, 3);
  assert.ok(goals.includes('mid') && goals.includes('safe'));
  assert.equal(B.goalTextFor('safe', W.leagueById.get('eng2')), 'STAY OUT OF THE BOTTOM THREE');
  assert.equal(B.goalTextFor('safe', W.leagueById.get('eng1')), 'AVOID RELEGATION');
});

test('board: expected points from the quick engine (favourite at home > underdog away)', () => {
  const c = newCareer('eng-london', 1);
  const l = S.leagueOf(c, 'eng1');
  const mk = (home, away, userSide) => ({ league: 'eng1', home, away, userSide });
  const fav = B.expectedPoints(c, W, mk('eng-london', 'eng-derby', 0)), dog = B.expectedPoints(c, W, mk('eng-derby', 'eng-london', 1));
  assert.ok(fav > 1.8 && fav < 3, `fav ${fav}`);
  assert.ok(fav > dog);
  const o = B.outcomeProbs(c, W, mk('eng-london', 'eng-derby', 0));
  assert.ok(Math.abs(o.win + o.draw + o.loss - 1) < 1e-9);
  assert.ok(l.clubs.length === 20);
});

test('board: a strong club losing every match is sacked after ≥ 1/3 of the season, never in the first 6', () => {
  for (const [id, seed] of [['eng-london', 1], ['ita-milano', 3], ['esp-barcelona', 5], ['ger-munchen', 2]]) {
    if (!W.clubById.get(id)) continue;
    const c = newCareer(id, seed);
    const R = S.leagueOf(c, c.user.league).rounds.length;
    let n = 0, warned = [];
    while (!c.finished && !c.board.sacked) {
      const { board } = step(c, 'L');
      n++;
      warned.push(...board.news);
      if (n <= 6) assert.ok(!board.sacked, `${id} sacked at match ${n}`);
    }
    assert.ok(c.board.sacked, `${id} sacked`);
    assert.ok(n >= Math.ceil(R / 3), `${id} sacked after ${n} of ${R}`);
    assert.ok(n <= Math.ceil(R / 3) + 6, `${id} sacked soon after: ${n}`);
    assert.ok(warned.includes('THE BOARD IS CONCERNED') && warned.includes('FINAL WARNING FROM THE BOARD'), `${id} warnings first`);
    assert.equal(c.board.sacked.reason, 'results');
    // once sacked, nothing moves
    const conf = c.board.conf;
    assert.equal(B.boardAfterMatch(c, W, { fixture: { league: c.user.league, home: id, away: id, userSide: 0 }, res: { s: [5, 0] } }).conf, conf);
  }
});

test('board: a weak start in the first 6 matches of a career never sacks; a club meeting its goal is never sacked', () => {
  // losing 6 matches then winning: never sacked
  const c = newCareer('eng-luton', 2);
  for (let i = 0; i < 6; i++) assert.ok(!step(c, 'L').board.sacked);
  while (!c.finished) assert.ok(!step(c, 'W').board.sacked);
  const v = B.boardSeasonEnd(c, W, c.summary);
  assert.equal(v.verdict, 'delighted');
  assert.ok(!v.sacked && v.met);
  // seasons that meet the goal: 'pleased' or 'delighted', never sacked (mid-season or at the end)
  let met = 0;
  for (const id of ['eng-london', 'eng-leeds', 'esp-valencia', 'ita-bari', 'ger-bremen', 'fra-marseille', 'eng-oldham', 'esp-burgos', 'ger-meppen', 'fra-nimes'])
    for (const seed of [1, 2, 3]) {
      if (!W.clubById.get(id)) continue;
      const s = playSeason(id, seed);
      if (!s.finished || !s.verdict.met) continue;
      met++;
      assert.ok(['pleased', 'delighted'].includes(s.verdict.verdict), `${id}/${seed} ${s.verdict.verdict}`);
      assert.ok(!s.board.sacked, `${id}/${seed}`);
    }
  assert.ok(met >= 8, `seasons meeting the goal: ${met}`);
});

test('board: season-end sacking for a big miss with low confidence; carry-over formula', () => {
  // the strong club that loses every match is out before the end; check the end rule directly
  const c = newCareer('eng-london', 1);
  c.board.games = 40;
  c.board.conf = 30;
  const n = S.leagueOf(c, 'eng1').clubs.length;
  const summary = (pos, rel = false) => ({ user: { pos, champion: pos === 1, promoted: false, relegated: rel } });
  const v = B.boardSeasonEnd(c, W, summary(n, true));
  assert.equal(v.verdict, 'sacked');
  assert.equal(c.board.sacked.reason, 'season');
  const d = newCareer('eng-london', 1);
  d.board.conf = 70;
  assert.equal(B.boardSeasonEnd(d, W, summary(1)).verdict, 'delighted');
  const e = newCareer('eng-london', 1);
  e.board.conf = 70;
  e.board.games = 40;
  assert.equal(B.boardSeasonEnd(e, W, summary(6)).verdict, 'disappointed');
  assert.ok(!e.board.sacked, 'a miss with confidence left is not a sacking');
  // next season: 50 + 0.5·(conf − 50) + 10 if the goal was met
  assert.equal(B.carryConf(null), 60);
  assert.equal(B.carryConf({ conf: 80, last: { met: true } }), 75);
  assert.equal(B.carryConf({ conf: 30, last: { met: false } }), 40);
  assert.equal(B.carryConf({ conf: 100, last: { met: true } }), 85);
  const prev = { conf: 80, last: { met: true, verdict: 'pleased', season: '1990-91', conf: 80 }, games: 38 };
  const nx = S.createCareer(W, { clubId: 'eng-leeds', seed: 1 });
  F.initFinance(nx, W);
  B.initBoard(nx, W, { carryFrom: prev });
  assert.equal(nx.board.conf, 75);
  assert.equal(nx.board.games, 38, 'career match count carries over');
  assert.deepEqual(nx.board.last, prev.last);
});

test('determinism: same club + seed → identical fin and board', () => {
  const a = playSeason('fra-ajaccio', 9), b = playSeason('fra-ajaccio', 9);
  assert.deepEqual(a.fin, b.fin);
  assert.deepEqual(a.board, b.board);
  assert.ok(ledgerOk(a.fin));
  const json = JSON.parse(JSON.stringify({ fin: a.fin, board: a.board }));
  assert.deepEqual(json, { fin: a.fin, board: a.board }, 'plain JSON');
});
