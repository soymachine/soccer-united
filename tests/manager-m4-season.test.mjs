// U20 M4 stream I — the transfer market wired into the season (season.js): CPU window weeks and the
// summer opening inside the loop, window news, the user's deals through the season.js wrappers (world
// rebuilt in place, condition / lineup moved by id), v3 packed saves, expiring contracts.
// node --test, real data files.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { careerWorld, emptyPeople, refreshWorld } from '../src/game/manager/people.js';
import * as S from '../src/game/manager/season.js';
import * as T from '../src/game/manager/transfer.js';
import * as M from '../src/game/manager/market.js';
import { offerRenewal, contractStatus } from '../src/game/manager/contracts.js';
import { isPacked } from '../src/game/manager/pack.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager/1990', f), 'utf8'));
const DATA = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const fresh = (club = 'eng-luton', seed = 7) => { const c = S.createCareer(careerWorld(DATA, emptyPeople()), { clubId: club, seed }); return { w: S.prepareCareer(c, DATA), c }; };   // as the game does (U61: fills the reserves)
/** Play on with the manager kept in the job (as the M4 measuring tools do). */
const keep = (c, w, n = Infinity) => { for (let i = 0; i < n && !c.finished; i++) { S.simulateUserMatch(c, w); if (c.board.conf < 50) c.board.conf = 50; } return c; };
const ledgerOk = (f) => f.bal === f.season.start + f.season.in - f.season.out;
const sumOk = (s) => s.in - s.out === s.gate + s.tv + s.prize + s.comm + s.wages + (s.trf || 0) + s.other + (s.bank || 0) + (s.build || 0) + (s.staff || 0);
const ids = (w, club) => w.squadOf(club).map((p) => p.id).sort();
const rich = (c) => { c.fin.budget.transfer = 30e6; c.fin.budget.wage = 3e6; };

test('a season with the market wired in: CPU moves, user squad untouched, window news, ledger, time', () => {
  const { w, c } = fresh();
  const squad0 = ids(w, 'eng-luton');
  assert.equal(c.mkt.y, c.year);
  assert.ok(c.news.some((n) => n.t.startsWith('TRANSFER WINDOW OPEN')));
  const t0 = performance.now(), seen = [];
  while (!c.finished) {
    const md = c.md;
    keep(c, w, 1);
    seen.push(...c.news.filter((n) => n.md === md + 1).map((n) => n.t));   // the news list keeps 60 lines
  }
  const ms = performance.now() - t0;
  assert.ok(ms < 2000, `season ${Math.round(ms)} ms`);
  const tx = c.mkt.tx;
  assert.ok(tx.length > 80, `CPU moves ${tx.length}`);
  assert.ok(tx.every((t) => t.to !== 'eng-luton' && t.from !== 'eng-luton'), 'no CPU move touches the user');
  assert.deepEqual(ids(w, 'eng-luton'), squad0, 'the user squad is unchanged');
  assert.ok(tx.some((t) => t.w >= Math.floor(T.MKT.winterAt * c.G)), 'winter moves');
  // window news: the summer and winter windows close, the winter one opens
  const txt = seen;
  assert.equal(txt.filter((t) => t === 'THE TRANSFER WINDOW IS CLOSED').length, 2);
  assert.equal(txt.filter((t) => t === 'THE WINTER TRANSFER WINDOW IS OPEN').length, 1);
  // CPU bids for the user's players came in (and expired with the window)
  assert.ok(txt.some((t) => / BID .* FOR | WANT .* ON LOAN/.test(t)), 'bids for the user');
  assert.equal(c.mkt.inbox.length, 0, 'bids expire with the window');
  assert.ok(ledgerOk(c.fin) && sumOk(c.fin.season));
  // the world moved: every moved player is at his new club
  for (const t of tx.slice(-20)) if (t.t !== 'ret') assert.equal(w.playerById.get(t.id).club, t.to, t.id);
});

test('NEXT SEASON runs the CPU summer opening on the new world (not in the first season)', () => {
  const { w, c } = fresh('ita-bari', 3);
  assert.equal(c.mkt.last, -1, 'first season: no opening');
  keep(c, w);
  const r = S.advanceSeason(c, w, DATA);
  const n = r.career, w2 = r.world;
  assert.equal(n.mkt.y, n.year);
  assert.equal(n.mkt.last, 0);
  const open = n.mkt.tx.filter((t) => t.w === 0);
  assert.ok(open.length > 100 && open.some((t) => t.t === 'free'), `opening moves ${open.length}`);
  for (const t of open.slice(0, 30)) assert.equal(w2.playerById.get(t.id).club, t.to);
  // the same with the market off: no CPU business
  const off = S.advanceSeason(c, w, DATA, { market: false });
  assert.equal(off.career.mkt.tx.length, 0);
});

test('the user\'s deals through season.js: purchase, free agent, loan in, accepted bid; world in place, cond / lineup by id', () => {
  const { w, c } = fresh();
  rich(c);
  const U = c.user.club;
  // condition records on every shirt number, tagged with the player id, and a saved lineup
  const team0 = S.clubTeam(c, w, U);
  for (const p of team0.players) c.cond[p.num] = { fat: 0, inj: 0, form: 0, tag: p.id };
  const lineup0 = team0.players.slice(0, 11).map((p) => p.num);
  // (records the matches create for new players carry no tag: tagged here, checked from then on)
  const tagged = () => {
    const t = S.clubTeam(c, w, U), ok = t.players.every((p) => !c.cond[p.num]?.tag || c.cond[p.num].tag === p.id);
    for (const p of t.players) if (c.cond[p.num] && !c.cond[p.num].tag) c.cond[p.num].tag = p.id;
    return ok;
  };

  // 1. a purchase: phase 1 (fee) then phase 2 (terms)
  const cand = M.searchPlayers(c, w, { forSaleOnly: true, foreignOk: false, sort: 'ovr', per: 40 }).rows.find((r) => r.block == null && !r.free);
  assert.ok(cand, 'a player to buy');
  const fee = S.bidUserFee(c, w, cand.id, cand.asking);
  assert.equal(fee.ok, true, JSON.stringify(fee));
  const ts = M.talkState(c, w, cand.id);
  const n0 = w.squadOf(U).length, bal0 = c.fin.bal;
  const sign = S.signUserTerms(c, w, cand.id, ts.terms);
  assert.equal(sign.ok, true, JSON.stringify(sign));
  assert.equal(sign.world, w, 'the same world object, rebuilt in place');
  assert.equal(w.playerById.get(cand.id).club, U);
  assert.equal(w.squadOf(U).length, n0 + 1);
  assert.equal(c.fin.bal, bal0 - cand.asking - ts.terms.bonus);
  assert.ok(c.fin.season.trf < 0 && ledgerOk(c.fin) && sumOk(c.fin.season));
  assert.ok(tagged(), 'cond follows the players by id');
  assert.ok(c.news[0].t.includes('SIGNS FROM'));
  const lu = S.remapLineup(lineup0, team0, sign.newTeam);
  const idsOf = (team, nums) => nums.map((n) => team.players.find((p) => p.num === n).id);
  assert.deepEqual(idsOf(sign.newTeam, lu), idsOf(team0, lineup0), 'the saved lineup keeps its players');

  // 2. a loan in
  const ln = M.searchPlayers(c, w, { foreignOk: false, sort: 'pot', per: 200, ageMax: 23 }).rows.find((r) => r.loanable && !r.free && r.block == null);
  assert.ok(ln, 'a loanable player');
  const lr = S.loanUserIn(c, w, ln.id);
  assert.equal(lr.ok, true, JSON.stringify(lr));
  assert.equal(w.playerById.get(ln.id).club, U);
  assert.deepEqual(w.playerById.get(ln.id).loan, { from: ln.club, y: c.year });
  assert.ok(tagged());
  // a borrowed player is not the user's to renew or release
  assert.equal(offerRenewal(c, w, ln.id, { wage: 1e6, years: 2 }).reason, 'loan');
  assert.equal(S.releaseUserPlayer(c, w, DATA, ln.id).reason, 'loan');
  assert.ok(!S.expiringPlayers(c, w).some((p) => p.id === ln.id));

  // 3. an accepted bid: list players, play on in the summer window until a bid comes
  const listed = w.squadOf(U).filter((p) => T.roleOf(w, U, p.id) !== 'key' && !p.loan && p.id !== cand.id).slice(0, 6);
  for (const p of listed) assert.equal(S.listUserPlayer(c, w, p.id, 1).listed, 1);
  for (let i = 0; i < 4 && !c.mkt.inbox.some((b) => !b.loan); i++) S.simulateUserMatch(c, w);
  const bi = c.mkt.inbox.findIndex((b) => !b.loan);
  assert.ok(bi >= 0, `a bid in the inbox (${JSON.stringify(c.mkt.inbox)})`);
  const bid = c.mkt.inbox[bi], n1 = w.squadOf(U).length, trf1 = c.fin.season.trf, tb = c.fin.budget.transfer;
  const sold = S.answerUserBid(c, w, bi, 'accept');
  assert.equal(sold.ok, true, JSON.stringify(sold));
  assert.equal(w.playerById.get(bid.id).club, bid.from);
  assert.equal(w.squadOf(U).length, n1 - 1);
  assert.equal(c.fin.season.trf, trf1 + bid.fee);
  assert.equal(c.fin.budget.transfer, Math.round(tb + T.MKT.saleShare * bid.fee));
  assert.ok(tagged(), 'cond by id after the sale');
  assert.ok(ledgerOk(c.fin) && sumOk(c.fin.season), JSON.stringify(c.fin.season));
  assert.ok(c.news[0].t.includes('SOLD TO'));
  assert.ok(!c.mkt.listed[bid.id]);

  // 4. a free agent at any time (outside the window): release a CPU player into the pool by the season end
  keep(c, w);
  assert.ok(sumOk(c.fin.season) && ledgerOk(c.fin));
  const { career: n, world: w2 } = S.advanceSeason(c, w, DATA);
  rich(n);
  keep(n, w2, 6);   // past the summer window
  rich(n);   // U62: the debt of last season's spending froze the transfers
  assert.equal(T.windowAt(n).open, false);
  const own = M.searchPlayers(n, w2, { league: 'free', foreignOk: false, per: 500 }).rows.find((r) => r.retained);
  assert.equal(own?.block, 'window', 'a retained free agent waits for the window');
  delete n.people.p[own.id].rt; refreshWorld(w2, n.people, n.year);   // U61: 26-man squads release nobody: his club lets this one go
  const fa = M.searchPlayers(n, w2, { league: 'free', foreignOk: false, per: 50 }).rows.find((r) => r.block == null);
  assert.ok(fa, 'a free agent');
  const ft = M.talkState(n, w2, fa.id);
  const fr = S.signUserTerms(n, w2, fa.id, ft.terms);
  assert.equal(fr.ok, true, JSON.stringify(fr));
  assert.equal(w2.playerById.get(fa.id).club, n.user.club);
  assert.ok(n.news[0].t.includes('FREE TRANSFER'));
  // the loaned player went home at the season end
  assert.equal(w2.playerById.get(ln.id).club === U, false);
});

test('a player the user loaned out can be renewed; his expiry is listed; borrowed players are not', () => {
  const { w, c } = fresh('eng-everton', 5);
  const U = c.user.club;
  const exp = S.expiringPlayers(c, w);
  assert.ok(exp.length > 0 && exp.every((p) => p.contract.until <= c.year + 1));
  // loan the first expiring outfield player out (what an accepted loan bid does)
  const p = exp.find((x) => x.pos !== 'GK');
  const old = S.clubTeam(c, w, U);
  T.executeLoan(c, w, { id: p.id, to: 'eng-luton' });
  S.refreshUserSquad(c, w, old);
  assert.equal(w.playerById.get(p.id).club, 'eng-luton');
  assert.deepEqual(S.userLoanedOut(c, w).map((x) => x.id), [p.id]);
  assert.ok(S.expiringPlayers(c, w).some((x) => x.id === p.id), 'listed while out on loan');
  const st = contractStatus(c, w, p.id);
  const r = offerRenewal(c, w, p.id, { wage: st.demand * 2, years: 2 });
  assert.equal(r.ok, true, JSON.stringify(r));
  const rr = S.renewUserPlayer(c, w, DATA, p.id, { wage: st.demand * 2, years: 3 });
  assert.equal(rr.ok, true);
  assert.equal(w.playerById.get(p.id).contract.until, c.year + 4);
  assert.ok(!S.expiringPlayers(c, w).some((x) => x.id === p.id));
});

test('expiring contracts: the NEXT SEASON list = the players who leave unless renewed', () => {
  const { w, c } = fresh('ger-bremen', 9);
  keep(c, w);
  const list = S.expiringPlayers(c, w);
  assert.ok(list.length >= 2, `expiring ${list.length}`);
  // renew one: off the list
  const keepId = list[0].id, st = contractStatus(c, w, keepId);
  const rr = S.renewUserPlayer(c, w, DATA, keepId, { wage: st.demand * 2, years: 2 });
  assert.equal(rr.ok, true);
  const left = S.expiringPlayers(c, w).map((p) => p.id);
  assert.ok(!left.includes(keepId) && left.length === list.length - 1);
  const { career: n, world: w2 } = S.advanceSeason(c, w, DATA);
  const gone = [...n.report.left, ...n.report.retired];
  for (const id of left) assert.ok(gone.includes(id), `${id} left or retired`);
  assert.equal(w2.playerById.get(keepId).club === n.user.club || n.report.retired.includes(keepId), true);
  // the hub warning's window: from 2/3 of the league season
  const R = S.leagueOf(n, n.user.league).rounds.length;
  assert.ok(Math.ceil((2 * R) / 3) < R);
});

test('determinism and v3 saves: identical continuation mid-season and after NEXT SEASON; v2 saves load', () => {
  const script = () => {
    const { w, c } = fresh('fra-marseille', 11);
    rich(c);
    const cand = M.searchPlayers(c, w, { forSaleOnly: true, foreignOk: false, per: 40 }).rows.find((r) => r.block == null && !r.free);
    S.bidUserFee(c, w, cand.id, cand.asking);
    S.signUserTerms(c, w, cand.id, M.talkState(c, w, cand.id).terms);
    keep(c, w, 6);
    return { w, c };
  };
  const a = script(), b = script();
  assert.equal(S.serializeCareer(a.c), S.serializeCareer(b.c), 'same seed, same career');
  // a v3 save mid-season (an open talk, listed players, the season's moves)
  const json = S.serializeCareer(a.c);
  const o = JSON.parse(json);
  assert.equal(o.v, 3); assert.ok(isPacked(o));
  assert.ok(json.length < JSON.stringify(a.c).length / 2, `packed ${json.length} vs ${JSON.stringify(a.c).length}`);
  const back = S.loadCareer(json);
  assert.equal(S.serializeCareer(back), json, 'round trip');
  const wb = S.prepareCareer(back, DATA);
  assert.deepEqual(S.clubTeam(back, wb, back.user.club), S.clubTeam(a.c, a.w, a.c.user.club));
  keep(a.c, a.w); keep(back, wb);
  assert.equal(S.serializeCareer(back), S.serializeCareer(a.c), 'the season ends the same');
  let ra = S.advanceSeason(a.c, a.w, DATA), rb = S.advanceSeason(back, wb, DATA);
  assert.equal(S.serializeCareer(rb.career), S.serializeCareer(ra.career), 'NEXT SEASON the same');
  // a save after NEXT SEASON (the summer opening done) continues the same
  const back2 = S.loadCareer(S.serializeCareer(ra.career)), w2 = S.prepareCareer(back2, DATA);
  keep(ra.career, ra.world, 8); keep(back2, w2, 8);
  assert.equal(S.serializeCareer(back2), S.serializeCareer(ra.career), 'season 2 the same');
  // a v2 save (plain JSON, no market) loads into v3 with a market from its current week
  const v2 = JSON.parse(JSON.stringify(b.c));
  v2.v = 2; delete v2.mkt;
  const l2 = S.loadCareer(JSON.stringify(v2));
  assert.equal(l2.v, 3);
  assert.equal(l2.mkt.y, l2.year);
  assert.equal(l2.mkt.last, l2.week - 1, 'the weeks already played are not run late');
  const wl = S.prepareCareer(l2, DATA);
  keep(l2, wl, 3);
  assert.ok(ledgerOk(l2.fin));
  assert.equal(S.loadCareer({ ...o, v: 99 }), null);
});

test('sacked careers have no market', () => {
  const { w, c } = fresh();
  c.board.sacked = { season: c.season, md: 0, reason: 'results' };
  assert.equal(S.hasMarket(c, w), false);
  const id = w.squadOf('eng-liverpool')[0].id;
  assert.equal(S.bidUserFee(c, w, id, 1e6).reason, 'over');
  assert.equal(S.signUserTerms(c, w, id, { wage: 1, years: 1 }).reason, 'over');
  assert.equal(S.marketTick(c, w).weeks.length, 0);
});
