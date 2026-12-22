// U19 M3 stream I — the season loop with the M3 modules wired in (manager/season.js career v2):
// ledger + board after every user matchday, prizes + verdict at the season end, sacking, the
// player pass at NEXT SEASON (people.js), releases / renewals in the season, v1 → v2 saves.
// node --test, no frameworks. Real data (data/manager/1990).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../src/game/manager/season.js';
import { careerWorld } from '../src/game/manager/people.js';
import { contractStatus } from '../src/game/manager/contracts.js';
import { wageBill } from '../src/game/manager/finance.js';
import { carryConf } from '../src/game/manager/board.js';
import { createStore, memoryBackend } from '../src/game/manager/store.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager/1990', f), 'utf8'));
const DATA = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const fresh = () => careerWorld(DATA, null);
const play = (c, w) => { while (!c.finished) S.simulateUserMatch(c, w); return c; };
const ledgerOk = (f) => f.bal === f.season.start + f.season.in - f.season.out;
const lose = (c, w) => { const f = S.nextUserFixture(c); return S.recordUserResult(c, w, { score: f.userSide ? [5, 0] : [0, 5], scorers: [] }); };

test('a full season with the ledger and the board wired in: consistent money, news, verdict, minutes', () => {
  for (const [id, seed] of [['ita-milano', 3], ['eng-luton', 7], ['ger-meppen', 2]]) {
    const w = fresh();
    const c = S.createCareer(w, { clubId: id, seed });
    assert.equal(c.v, S.CAREER_VERSION);   // U20 M4-I: v3 (packed saves)
    assert.ok(c.fin && c.board && c.people && c.min, 'v2 fields');
    assert.equal(c.user.goal, c.board.goal);
    assert.ok(c.news.some((n) => /^WAGE BUDGET/.test(n.t)) && c.news.some((n) => /^THE BOARD EXPECTS/.test(n.t)));
    const start = c.fin.bal;
    play(c, w);
    const f = c.fin, s = f.season, l = S.leagueOf(c, c.user.league), R = l.rounds.length;
    assert.ok(ledgerOk(f), `${id}: bal = start + in − out`);
    assert.equal(s.start, start);
    assert.equal(s.in - s.out, s.gate + s.tv + s.prize + s.comm + s.wages + (s.trf || 0) + s.other);   // U20 M4-I: + transfers
    assert.ok(s.gate > 0 && s.tv > 0 && s.comm > 0 && s.wages < 0, id);
    if (!S.isSacked(c)) {
      assert.ok(s.prize > 0, `${id} prize`);
      assert.ok(Math.abs(-s.wages - 12 * wageBill(c, w)) <= R, `${id} wages = 12 × monthly bill`);
      const homes = S.userFixtures(c).filter((x) => x.userSide === 0).length;
      const ends = c.summary.user.promoted || c.summary.user.relegated ? 2 : 1;
      assert.equal(f.log.length, Math.min(60, homes + 4 * R + ends));
      assert.ok(['delighted', 'pleased', 'satisfied', 'disappointed'].includes(c.summary.user.verdict), c.summary.user.verdict);
      assert.equal(c.board.last.season, c.season);
      assert.equal(c.board.last.met, c.summary.user.goalMet);
      assert.equal(c.board.games, R);
    }
    assert.ok(c.summary.fin && c.summary.fin.bal === f.bal, 'summary money');
    assert.ok(c.news.some((n) => /^THE BOARD IS|^YOU HAVE BEEN SACKED/.test(n.t)), 'verdict news');
    assert.ok(c.news.some((n) => /^PRIZE MONEY/.test(n.t)) || S.isSacked(c));
    assert.ok(f.lastAtt && f.lastAtt.att > 0, 'last crowd');
    // minutes by player id: the XI regulars near a full season, nobody above it
    const mins = S.seasonMinutes(c), vals = Object.values(mins);
    assert.ok(vals.length >= 11 && vals.every((v) => v > 0 && v <= 1));
    assert.ok(vals.filter((v) => v >= 0.5).length >= 9, `${id} regulars`);
    for (const pid of Object.keys(mins)) assert.equal(w.playerById.get(pid).club, id);
  }
});

test('a strong club that loses every match is sacked; the career refuses fixtures, results, releases and a next season', () => {
  const w = fresh();
  const c = S.createCareer(w, { clubId: 'eng-london', seed: 1 });
  const R = S.leagueOf(c, 'eng1').rounds.length;
  let n = 0;
  while (!S.isSacked(c) && !c.finished) { lose(c, w); n++; }
  assert.ok(S.isSacked(c), 'sacked');
  assert.equal(c.board.sacked.reason, 'results');
  assert.ok(n > 6 && n >= Math.ceil(R / 3) && n <= Math.ceil(R / 3) + 6, `sacked after ${n} of ${R}`);
  assert.ok(c.news.some((x) => x.t === 'YOU HAVE BEEN SACKED'));
  assert.ok(c.news.some((x) => x.t === 'FINAL WARNING FROM THE BOARD'));
  // the season was played out by the quick engine: complete tables, a summary, no more money
  assert.ok(c.finished && c.summary && c.summary.user.sacked);
  for (const l of c.leagues) for (const r of l.res) for (const x of r) assert.ok(x);
  assert.ok(c.sackedAt && c.sackedAt.pos >= 1);
  assert.equal(c.board.games, n);
  const json = S.serializeCareer(c);
  assert.equal(S.simulateUserMatch(c, w), null);
  assert.equal(S.recordUserResult(c, w, { score: [1, 0], scorers: [] }), null);
  const pid = w.squadOf('eng-london').at(-1).id;
  assert.equal(S.releaseUserPlayer(c, w, DATA, pid).reason, 'over');
  assert.equal(S.renewUserPlayer(c, w, DATA, pid, { wage: 99999, years: 2 }).reason, 'over');
  assert.equal(S.nextSeason(c, w, DATA), null);
  assert.equal(S.advanceSeason(c, w, DATA), null);
  assert.equal(S.serializeCareer(c), json, 'nothing moved');
  // the save keeps the sacking
  assert.ok(S.isSacked(S.loadCareer(json)));
});

test('two seasons chained through NEXT SEASON: the player pass applies (ages +1, squads change), money and board carry over', () => {
  let w = fresh();
  let c = S.createCareer(w, { clubId: 'ita-milano', seed: 11 });
  play(c, w);
  assert.ok(!S.isSacked(c));
  const oldSquad = w.squadOf('ita-milano').map((p) => p.id);
  const oldTeam = S.userTeam(c, w);
  const oldConf = c.board.conf, oldBal = c.fin.bal, met = c.board.last.met;
  const r = S.advanceSeason(c, w, DATA);
  const n = r.career, w2 = r.world;
  assert.equal(n.year, 1991); assert.equal(n.season, '1991-92');
  assert.equal(w2.year, 1991, 'the new world is the new season');
  assert.equal(n.people.y, 1991);
  // ages +1 for every player still at the club
  const newTeam = S.userTeam(n, w2);
  let same = 0;
  for (const p of newTeam.players) {
    const q = oldTeam.players.find((x) => x.id === p.id);
    if (q && q.age != null) { assert.equal(p.age, q.age + 1, p.id); same++; }
  }
  assert.ok(same >= 10, `players kept ${same}`);
  // the report (user club), and its players resolve in the new world
  const rep = n.report;
  assert.ok(rep && Array.isArray(rep.retired) && Array.isArray(rep.left) && Array.isArray(rep.youth) && rep.risers.length + rep.fallers.length > 0);
  assert.ok(!('counts' in rep), 'league-wide counts are not saved');
  for (const id of [...rep.retired, ...rep.left]) { assert.ok(w2.playerById.has(id)); assert.ok(!w2.squadOf('ita-milano').some((p) => p.id === id)); }
  for (const id of rep.youth) assert.equal(w2.playerById.get(id).club, 'ita-milano');
  const newSquad = w2.squadOf('ita-milano').map((p) => p.id);
  assert.notDeepEqual(newSquad.slice().sort(), oldSquad.slice().sort(), 'the squad changed');
  assert.ok(newSquad.length >= 18);
  // nobody left with a contract that ended
  for (const p of w2.squadOf('ita-milano')) assert.ok(p.contract.until > 1991, `${p.id} ${p.contract.until}`);
  // money and board carry over
  // U20 M4-R: + the tribunal fees CPU clubs paid in the summer for the user's out-of-contract players
  const tribIn = (n.mkt?.tx || []).filter((t) => t.t === 'trib' && t.from === 'ita-milano').reduce((a, t) => a + t.fee, 0);
  assert.equal(n.fin.bal, oldBal + tribIn);
  assert.deepEqual(n.fin.hist.at(-1), { season: '1990-91', in: c.fin.season.in, out: c.fin.season.out, bal: oldBal });
  assert.equal(n.board.conf, carryConf({ conf: oldConf, last: { met } }));
  assert.equal(n.history[0].verdict, c.summary.user.verdict);
  assert.ok(n.news.some((x) => /^PRE-SEASON:/.test(x.t)));
  // the second season plays, and chains again
  play(n, w2);
  assert.ok(ledgerOk(n.fin));
  if (!S.isSacked(n)) {
    const r3 = S.advanceSeason(n, w2, DATA);
    assert.equal(r3.career.year, 1992);
    assert.equal(r3.world.year, 1992);
    assert.equal(r3.career.history.length, 2);
    assert.equal(r3.career.fin.hist.length, 2);
    // the world rebuilt from the saved career = the world advanceSeason returned
    const back = S.loadCareer(S.serializeCareer(r3.career));
    const w3 = S.prepareCareer(back, DATA);
    assert.deepEqual(w3.squadOf('ita-milano').map((p) => `${p.id}:${p.ovr}`), r3.world.squadOf('ita-milano').map((p) => `${p.id}:${p.ovr}`));
  }
});

test('v1 saves load: overlay added, money and board initialised from the season so far, play continues', () => {
  const w = fresh();
  const c = S.createCareer(w, { clubId: 'esp-burgos', seed: 4 });
  for (let i = 0; i < 5; i++) S.simulateUserMatch(c, w);
  const v1 = JSON.parse(JSON.stringify(c));   // U20 M4-I: v1 saves were plain JSON (serializeCareer packs now)
  v1.v = 1; delete v1.people; delete v1.min; delete v1.fin; delete v1.board; delete v1.mkt;
  v1.user.goal = 'mid';   // the M2 goal the save was given (kept by the upgrade)
  const back = S.loadCareer(JSON.stringify(v1));
  assert.ok(back, 'v1 accepted');
  assert.equal(back.v, S.CAREER_VERSION);
  assert.deepEqual(back.people, { p: {}, add: [] });
  assert.equal(back.minFrom, 5);
  assert.equal(back.fin, undefined, 'money needs the world');
  const w2 = S.prepareCareer(back, DATA);
  assert.ok(back.fin && back.board);
  assert.ok(ledgerOk(back.fin));
  assert.deepEqual([...new Set(back.fin.log.map((e) => e.md))].sort(), [1, 2, 3, 4, 5]);
  assert.equal(back.fin.season.wages, c.fin.season.wages, 'the same wages booked again');
  assert.equal(back.fin.season.gate, c.fin.season.gate, 'the same crowds');
  assert.equal(back.board.goal, 'mid'); assert.equal(back.user.goal, 'mid');
  assert.equal(back.board.games, 5);
  assert.equal(back.board.conf, 60);
  play(back, w2);
  assert.ok(ledgerOk(back.fin));
  const mins = S.seasonMinutes(back);
  const R = S.leagueOf(back, back.user.league).rounds.length;
  assert.ok(Object.values(mins).every((v) => v <= 1));
  assert.ok(Object.values(mins).some((v) => v > (R - 5) / R - 0.01), 'tracked rounds only');
  // other versions still refused
  assert.equal(S.loadCareer({ ...v1, v: 99 }), null);
});

test('release mid-season: cost booked, cond remapped by id, squad valid, saved lineups survive', () => {
  let w = fresh();
  const c = S.createCareer(w, { clubId: 'ger-munchen', seed: 21 });
  for (let i = 0; i < 6; i++) S.simulateUserMatch(c, w);
  const t0 = S.clubTeam(c, w, 'ger-munchen');
  // a starter (shirt numbers of everybody behind him move) with a condition record
  const victim = t0.players.find((p) => p.starter && p.pos === 'MF');
  for (const p of t0.players) c.cond[p.num] = { fat: p.num / 100, inj: 0, form: 0 };
  const condById = new Map(t0.players.map((p) => [p.id, c.cond[p.num]]));
  const xi0 = t0.players.filter((p) => p.starter).map((p) => p.num);
  const bal0 = c.fin.bal, n0 = w.squadOf('ger-munchen').length;
  const r = S.releaseUserPlayer(c, w, DATA, victim.id);
  assert.ok(r.ok, r.reason);
  assert.ok(r.cost > 0 && r.months > 0);
  assert.deepEqual(c.fin.log[0], { md: c.md, k: 'release', amt: -r.cost });
  assert.equal(c.fin.bal, bal0 - r.cost);
  assert.ok(ledgerOk(c.fin));
  assert.ok(c.news[0].t.includes('RELEASED'));
  w = r.world;
  assert.equal(w.squadOf('ger-munchen').length, n0 - 1);
  assert.ok(w.playerById.get(victim.id).free);
  const t1 = S.clubTeam(c, w, 'ger-munchen');
  assert.ok(!t1.players.some((p) => p.id === victim.id));
  assert.equal(t1.players.filter((p) => p.starter).length, 11);
  // the condition records follow the players, not the numbers
  assert.equal(Object.keys(c.cond).length, t1.players.length);
  for (const p of t1.players) assert.deepEqual(c.cond[p.num], condById.get(p.id), p.id);
  // a saved lineup holding the released number: remapped by id (gap filled from the same line) …
  const lu = S.remapLineup(xi0, t0, t1);
  assert.equal(lu.length, 11); assert.equal(new Set(lu).size, 11);
  assert.ok(lu.every((n) => t1.players.some((p) => p.num === n)));
  const slot = xi0.indexOf(victim.num), sub = t1.players.find((p) => p.num === lu[slot]);
  assert.equal(sub.pos, 'MF');
  xi0.forEach((n, i) => { if (i !== slot) assert.equal(t1.players.find((p) => p.num === lu[i]).id, t0.players.find((p) => p.num === n).id); });
  // … and an un-remapped one (a number that is gone) still builds a team: the best fit XI plays
  const stale = [...xi0.slice(0, 10), 99];
  const res = S.simulateUserMatch(c, w, { lineup: stale });
  assert.ok(res && res.s.length === 2);
  assert.equal(S.userTeam(c, w).players.filter((p) => p.starter).length, 11);
  // the wage bill charged from now on is the new squad's
  assert.ok(ledgerOk(c.fin));
  assert.equal(c.fin.log.find((e) => e.k === 'wages').amt, -Math.round(12 * wageBill(c, w) / S.leagueOf(c, 'ger1').rounds.length));
  // refused below 16 players / 2 keepers
  let ww = w, guard = 0, last = null;
  while (guard++ < 40) {
    const out = ww.squadOf('ger-munchen').filter((p) => p.pos !== 'GK').at(-1);
    last = S.releaseUserPlayer(c, ww, DATA, out.id);
    if (!last.ok) break;
    ww = last.world;
  }
  assert.equal(last.reason, 'squad');
  assert.equal(ww.squadOf('ger-munchen').length, 16);
  const gks = ww.squadOf('ger-munchen').filter((p) => p.pos === 'GK');
  if (gks.length === 2) assert.equal(S.releaseUserPlayer(c, ww, DATA, gks[0].id).reason, 'squad');
  assert.ok(ledgerOk(c.fin));
});

test('renewal in the season: an accepted offer changes the world (wage bill), a low one is refused with a counter', () => {
  let w = fresh();
  const c = S.createCareer(w, { clubId: 'fra-marseille', seed: 5 });
  const p = w.squadOf('fra-marseille').find((x) => contractStatus(c, w, x.id).expiring);
  assert.ok(p, 'an expiring contract');
  const st = contractStatus(c, w, p.id);
  const low = S.renewUserPlayer(c, w, DATA, p.id, { wage: Math.round(st.demand * 0.5), years: 3 });
  assert.equal(low.ok, false); assert.equal(low.reason, 'low'); assert.ok(low.counter.wage > 0);
  assert.equal(low.world, undefined);
  const bill0 = wageBill(c, w);
  const ok = S.renewUserPlayer(c, w, DATA, p.id, { wage: low.counter.wage, years: low.counter.years });
  assert.ok(ok.ok, ok.reason);
  w = ok.world;
  assert.deepEqual(w.playerById.get(p.id).contract, { until: ok.until, wage: ok.wage });
  assert.equal(wageBill(c, w), bill0 - st.wage + ok.wage);
  assert.ok(c.news[0].t.includes('SIGNS UNTIL'));
  // renewed players stay at NEXT SEASON
  play(c, w);
  if (!S.isSacked(c)) {
    const r = S.advanceSeason(c, w, DATA);
    assert.ok(r.career.report.renewed.includes(p.id));
    assert.equal(r.world.playerById.get(p.id).club, 'fra-marseille');
  }
});

test('save size after two seasons; store round-trip of a v2 career', async () => {
  let w = fresh();
  let c = S.createCareer(w, { clubId: 'eng-derby', seed: 8 });
  w = S.prepareCareer(c, DATA);   // as the game does (U61: fills the reserves)
  for (let k = 0; k < 2; k++) {
    play(c, w);
    if (S.isSacked(c)) break;
    const r = S.advanceSeason(c, w, DATA);
    c = r.career; w = r.world;
  }
  for (let i = 0; i < 3; i++) S.simulateUserMatch(c, w);
  const json = S.serializeCareer(c);
  console.log(`# save after two seasons + 3 matchdays: ${(json.length / 1024).toFixed(0)} kB`);
  assert.ok(json.length < 900000, `save ${json.length}`);
  const st = createStore(memoryBackend());
  await st.save(c);
  const back = await st.load();
  assert.equal(S.serializeCareer(back), json);
  const w2 = S.prepareCareer(back, DATA);
  S.simulateUserMatch(back, w2); S.simulateUserMatch(c, w);
  assert.equal(S.serializeCareer(back), S.serializeCareer(c), 'continuing the loaded copy = continuing the original');
});

test('determinism: the same seed and the same inputs give the same career, across NEXT SEASON', () => {
  const run = () => {
    let w = fresh();
    let c = S.createCareer(w, { clubId: 'ita-bari', seed: 99 });
    const f = S.nextUserFixture(c), ut = S.userTeam(c, w);
    S.recordUserResult(c, w, { score: f.userSide ? [1, 2] : [2, 1], scorers: [{ team: f.userSide, num: ut.players[9].num, minute: 30 }], played: ut.players.slice(0, 11).map((p) => ({ num: p.num, frac: 1, sta: 0.6 })) });
    const exp = w.squadOf('ita-bari').find((p) => contractStatus(c, w, p.id).expiring);
    if (exp) { const r = S.renewUserPlayer(c, w, DATA, exp.id, { wage: contractStatus(c, w, exp.id).demand * 2, years: 2 }); if (r.ok) w = r.world; }
    const rel = S.releaseUserPlayer(c, w, DATA, w.squadOf('ita-bari').at(-1).id);
    if (rel.ok) w = rel.world;
    play(c, w);
    if (!S.isSacked(c)) { const r = S.advanceSeason(c, w, DATA); c = r.career; w = r.world; for (let i = 0; i < 4; i++) S.simulateUserMatch(c, w); }
    return S.serializeCareer(c);
  };
  const a = run(), b = run();
  assert.equal(a, b);
  assert.ok(JSON.parse(a).year >= 1990);
});

// U19 orchestrator (D-U19-O-1/2)
test('expiring contracts: news reminder at 2/3 of the season and with 5 matches left', () => {
  const w = fresh();
  const c = S.createCareer(w, { clubId: 'eng-luton', seed: 5 });
  play(c, w);
  const hits = c.news.filter((n) => /CONTRACTS? END IN THE SUMMER/.test(n.t));
  assert.ok(hits.length >= 1 && hits.length <= 2, `reminders ${hits.length}`);
});
test('a title challenger within 2 places of the line is never sacked mid-season', async () => {
  const { goalLine } = await import('../src/game/manager/board.js');
  const w = fresh();
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const c = S.createCareer(w, { clubId: 'ita-milano', seed });
    if (c.board.goal !== 'title') continue;
    while (!c.finished) {
      const before = c.board.sacked;
      S.simulateUserMatch(c, w);
      if (!before && c.board.sacked && c.board.sacked.reason === 'results') {
        assert.ok(c.sackedAt.pos > goalLine('title') + 2, `sacked at ${c.sackedAt.pos}`);
      }
      if (c.board.sacked) break;
    }
  }
});
