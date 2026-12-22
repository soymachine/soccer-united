// U21 E-MGR — historical rule events by season (src/game/manager/events.js, docs/design/MANAGER-EVENTS.md):
// the table, points by year, UEFA 3+2 with assimilation, Bosman, match rules, NEXT SEASON news, the squad
// cap 26 and the compact c.mkt.tx. node --test, real data (data/manager/1990), assertions on ids only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as E from '../src/game/manager/events.js';
import * as S from '../src/game/manager/season.js';
import * as T from '../src/game/manager/transfer.js';
import * as M from '../src/game/manager/cpu-market.js';
import { careerWorld, emptyPeople, refreshWorld, seasonEndPeople } from '../src/game/manager/people.js';
import { BOSMAN_YEAR } from '../src/game/manager/contracts.js';
import { packCareer, unpackCareer } from '../src/game/manager/pack.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager/1990', f), 'utf8'));
const DATA = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const jclone = (x) => JSON.parse(JSON.stringify(x));
/** A career started in `year` (the data is 1990; a later start must still get the right rules). */
function at(year, club = 'eng-luton', seed = 7) {
  const w = careerWorld(DATA, emptyPeople(), year);
  return { w, c: S.createCareer(w, { clubId: club, seed, year }) };
}
const countryOf = (w, id) => w.clubById.get(id).country;

const ITFR = E.EVENTS.find((e) => e.id === 'pts3-ita-fra');
test('the table: sorted, news lines ≤ 52 uppercase ASCII, Bosman unified', () => {
  assert.ok(Object.isFrozen(E.EVENTS));
  for (let i = 1; i < E.EVENTS.length; i++) assert.ok(E.EVENTS[i - 1].year <= E.EVENTS[i].year);
  for (const e of E.EVENTS) {
    assert.ok(e.news.length <= 52 && /^[A-Z0-9 :+()',.-]+$/.test(e.news), e.news);
    for (const k of ['ENG', 'ESP', 'ITA', 'GER', 'FRA']) { const t = E.newsFor(e, k); assert.ok(t && t.length <= 52 && t === t.toUpperCase(), t); }
  }
  assert.deepEqual(E.EVENTS.map((e) => [e.id, e.year]), [['uefa32', 1991], ['eurogroups', 1991], ['backpass', 1992], ['eurosemis', 1993], ['eurofour', 1994], ['pts3-ita-fra', 1994], ['pts3-esp-ger', 1995], ['bosman', 1995], ['pts3-euro', 1995], ['subs3', 1995]]);
  assert.equal(E.bosmanYear(), 1995);
  assert.equal(BOSMAN_YEAR, E.bosmanYear());
  assert.equal(T.MKT.bosmanYear, E.bosmanYear());
  assert.ok(T.preBosman(1994) && !T.preBosman(1995));
  assert.deepEqual(E.eventsAt(1995).map((e) => e.id), ['pts3-esp-ger', 'bosman', 'pts3-euro', 'subs3']);
  assert.deepEqual(E.eventsAt(1996), []);
  assert.equal(E.newsFor(ITFR, 'ITA'), 'NEW RULE: 3 POINTS FOR A WIN');
  assert.equal(E.newsFor(ITFR, 'ENG'), 'ITALY AND FRANCE: 3 POINTS FOR A WIN');
  assert.equal(E.newsFor(ITFR), null);
});

test('rulesFor folds the table by year and country', () => {
  assert.deepEqual(E.rulesFor(1990, 'ITA'), { foreignRule: 'limit', backPass: false, winPoints: 2, bosman: false, maxSubs: 2, euro: 'ko2', euroWin: 2 });
  assert.deepEqual(E.rulesFor(1990, 'ENG'), { foreignRule: 'limit', backPass: false, winPoints: 3, bosman: false, maxSubs: 2, euro: 'ko2', euroWin: 2 });
  assert.equal(E.rulesFor(1991, 'GER').foreignRule, '3+2');
  assert.equal(E.rulesFor(1991, 'GER').backPass, false);
  assert.equal(E.rulesFor(1992, 'GER').backPass, true);
  assert.equal(E.rulesFor(1993, 'ITA').winPoints, 2);
  assert.equal(E.rulesFor(1994, 'ITA').winPoints, 3);
  assert.equal(E.rulesFor(1994, 'FRA').winPoints, 3);
  assert.equal(E.rulesFor(1994, 'ESP').winPoints, 2);
  assert.equal(E.rulesFor(1995, 'ESP').winPoints, 3);
  assert.equal(E.rulesFor(1995, 'GER').winPoints, 3);
  assert.deepEqual(E.rulesFor(1995, 'ESP'), { foreignRule: 'bosman', backPass: true, winPoints: 3, bosman: true, maxSubs: 3, euro: 'g4', euroWin: 3 });
  assert.equal(E.rulesFor(1994, 'ESP').maxSubs, 2);
  assert.equal(E.rulesFor(1990, 'ITA', { winPoints: 2 }).winPoints, 2);
});

test('matchRules: 2 subs until 1994–95, 3 from 1995–96; back pass from 1992–93', () => {
  for (const [y, r] of [[1990, { maxSubs: 2, backPass: false }], [1991, { maxSubs: 2, backPass: false }], [1992, { maxSubs: 2, backPass: true }],
    [1994, { maxSubs: 2, backPass: true }], [1995, { maxSubs: 3, backPass: true }], [1996, { maxSubs: 3, backPass: true }]]) {
    const { w, c } = at(y, 'ita-milano');
    assert.deepEqual(S.matchRules(c, w), r, `${y}`);
    assert.deepEqual(S.matchRules(c), r, `${y} without a world`);
  }
});

test('points by year: the world leagues and the tables follow the switch (Italy 1994, Spain 1995, England always 3)', () => {
  const wp = (y) => Object.fromEntries(careerWorld(DATA, emptyPeople(), y).leagues.map((l) => [l.id, l.winPoints]));
  assert.equal(wp(1990).ita1, 2);
  assert.equal(wp(1993).ita1, 2);
  assert.equal(wp(1994).ita1, 3); assert.equal(wp(1994).fra2, 3); assert.equal(wp(1994).esp1, 2); assert.equal(wp(1994).eng1, 3);
  assert.equal(wp(1995).esp1, 3); assert.equal(wp(1995).ger2, 3);
  for (const [y, club, k] of [[1993, 'ita-milano', 2], [1994, 'ita-milano', 3], [1994, 'esp-madrid', 2], [1995, 'esp-madrid', 3], [1991, 'eng-luton', 3]]) {
    const { w, c } = at(y, club);
    for (let i = 0; i < 6; i++) S.simulateUserMatch(c, w, { market: false });
    assert.equal(S.winPointsOf(c, w, c.user.league), k);
    const t = S.leagueTable(c, w, c.user.league);
    assert.ok(t.some((r) => r.w > 0));
    for (const r of t) assert.equal(r.pts, k * r.w + r.d, `${y} ${club} ${r.club}`);
  }
});

test('Bosman: EU nationals are not foreign in an EU league from 1995; non-EU still are; British still exempt in England', () => {
  for (const n of ['AUT', 'BEL', 'DEN', 'ENG', 'FIN', 'FRA', 'GER', 'GRE', 'IRL', 'ITA', 'LUX', 'NED', 'NIR', 'POR', 'SCO', 'ESP', 'SWE', 'WAL']) assert.ok(E.isEU(n), n);
  for (const n of ['YUG', 'BRA', 'NOR', 'SUI', 'URS', 'CRO', 'TCH', 'SEN']) assert.ok(!E.isEU(n), n);
  // every EU code of the data is in the list (the data's nationality codes)
  const nats = new Set(DATA.players.players.map((p) => p.nat));
  for (const n of ['AUT', 'BEL', 'DEN', 'ENG', 'IRL', 'NED', 'NIR', 'POR', 'SCO', 'SWE', 'WAL', 'ESP', 'ITA', 'GER', 'FRA']) assert.ok(nats.has(n), n);
  assert.equal(T.isForeign({ nat: 'NED' }, 'ITA', 1994), true);
  assert.equal(T.isForeign({ nat: 'NED' }, 'ITA', 1995), false);
  assert.equal(T.isForeign({ nat: 'NED' }, 'ITA'), true);   // no year: the base rule
  assert.equal(T.isForeign({ nat: 'BRA' }, 'ITA', 1995), true);
  assert.equal(T.isForeign({ nat: 'SCO' }, 'ENG', 1991), false);
  assert.equal(T.isForeign({ nat: 'SCO' }, 'ITA', 1991), true);
  // 1995: the limit is 3 non-EU players, assimilation no longer counts
  const { w, c } = at(1995, 'ita-milano');
  for (const id of w.clubById.keys()) assert.equal(T.foreignLimitOf(c, w, id), 3);
  const lim = T.foreignLimits(c, w, 'ita-milano');
  assert.equal(lim.rule, 'bosman');
  const s = T.foreignState(w, 'ita-milano');
  assert.equal(s.assim, 0);
  assert.equal(s.foreign, w.squadOf('ita-milano').filter((p) => p.nat !== 'ITA' && !E.isEU(p.nat)).length);
});

test('UEFA 3+2: assimilation estimate (a plausible minority), class follows the country of the spell', () => {
  const w = careerWorld(DATA, emptyPeople(), 1991);
  let F = 0, A = 0;
  for (const l of w.leagues) for (const id of l.clubs) for (const p of w.squadOf(id)) {
    const cl = T.foreignClass(p, l.country, 1991, 1990, w);
    if (cl === 'assim') { A++; assert.ok(1991 - (1990 - +p.birth.slice(0, 4)) >= 0); assert.ok(1990 - +p.birth.slice(0, 4) >= 23, `${p.id} young`); } else if (cl) F++;
  }
  const share = A / (A + F);
  assert.ok(share >= 0.15 && share <= 0.35, `assimilated share ${share}`);
  // the estimate is deterministic and ≤ the data year; a youth record joined in its intake year
  const p0 = [...w.playerById.values()].find((p) => T.foreignClass(p, countryOf(w, p.club), 1991, 1990, w) === 'assim');
  assert.equal(T.spellStart(p0), T.spellStart({ ...p0 }));
  assert.ok(T.spellStart(p0) <= 1986);
  assert.equal(T.spellStart({ id: 'y1993-eng-luton-1', birth: '1976-01-01' }), 1993);
  assert.equal(T.spellStart({ ...p0, cy: 1991 }), 1991);
  // assimilated in Italy is a newcomer anywhere else
  const k = countryOf(w, p0.club), other = ['ENG', 'ESP', 'ITA', 'GER', 'FRA'].find((x) => x !== k && x !== p0.nat);
  assert.equal(T.foreignClass(p0, other, 1991, 1990, w), 'foreign');
  assert.equal(T.foreignClass(p0, k, 1990, 1990, w), 'foreign');   // 1990: the base limit, no assimilation
});

test('UEFA 3+2: canRegister caps 3 non-assimilated and 5 in all; reasons and texts; grandfathered clubs keep', () => {
  const { w, c } = at(1991, 'eng-luton');
  const me = 'ger-dortmund', k = countryOf(w, me);
  const inCountry = [...w.playerById.values()].filter((p) => p.club && !p.res && p.club !== me && countryOf(w, p.club) === k);
  const assim = inCountry.filter((p) => T.foreignClass(p, k, 1991, 1990, w) === 'assim');
  const fresh = inCountry.filter((p) => T.foreignClass(p, k, 1991, 1990, w) === 'foreign');
  assert.ok(assim.length >= 4 && fresh.length >= 4);
  // empty the club of foreigners, then move players in through the overlay
  const own = w.squadOf(me).filter((p) => T.foreignClass(p, k, 1991, 1990, w)).map((p) => p.id);
  own.push(...w.squadOf(me).filter((p) => p.pos !== 'GK' && !own.includes(p.id)).slice(-6).map((p) => p.id));   // U61: room under the 26-man cap
  const set = (ids) => {
    c.people = emptyPeople();
    for (const id of own) c.people.p[id] = { club: null, fa: 1991, lc: me };
    for (const id of ids) c.people.p[id] = { club: me };
    refreshWorld(w, c.people, 1991);
  };
  set(fresh.slice(0, 3).map((p) => p.id));
  assert.deepEqual(T.foreignState(w, me), { rule: '3+2', foreign: 3, assim: 0 });
  assert.deepEqual(T.foreignLimits(c, w, me), { rule: '3+2', foreign: 3, total: 5 });
  const r1 = T.canRegister(c, w, me, fresh[3]);
  assert.deepEqual(r1, { ok: false, reason: 'foreign', rule: '3+2', cls: 'foreign', n: 3, max: 3 });
  assert.equal(T.foreignText(r1), '3+2 RULE: 3 NON-ASSIMILATED ALREADY');
  assert.deepEqual(T.canRegister(c, w, me, assim[0]), { ok: true, cls: 'assim' });
  set([...fresh.slice(0, 3), ...assim.slice(0, 2)].map((p) => p.id));
  const r2 = T.canRegister(c, w, me, assim[2]);
  assert.deepEqual(r2, { ok: false, reason: 'foreign', rule: '3+2', cls: 'total', n: 5, max: 5 });
  assert.equal(T.foreignText(r2), '3+2 RULE: 5 FOREIGNERS ALREADY');
  assert.equal(T.foreignCount(w, me), 5);
  assert.equal(T.foreignLimitOf(c, w, me), 5);
  // 4 assimilated + 0 newcomers: room for one more of either class
  set(assim.slice(0, 4).map((p) => p.id));
  assert.equal(T.canRegister(c, w, me, fresh[0]).ok, true);
  assert.equal(T.canRegister(c, w, me, assim[4] || assim[0]).ok, assim.length > 4);
  // a native is always fine; the base / Bosman texts
  assert.equal(T.canRegister(c, w, me, inCountry.find((p) => p.nat === k)).ok, true);
  assert.equal(T.foreignText({ ok: false, reason: 'foreign', rule: 'limit', max: 3 }), 'FOREIGN PLAYER LIMIT REACHED (3)');
  assert.equal(T.foreignText({ ok: false, reason: 'foreign', rule: 'bosman', max: 3 }), 'NON-EU PLAYER LIMIT REACHED (3)');
  assert.equal(T.foreignText({ ok: false, reason: 'full', max: 40 }), 'YOUR SQUAD IS FULL (40 PLAYERS)');
});

test('moves set the spell start: abroad = this season, within the country kept, home dropped; packed and round-tripped', () => {
  const { w, c } = at(1991, 'eng-luton');
  const ita = [...w.playerById.values()].find((p) => p.club?.startsWith('ita-') && p.nat === 'BRA' && T.foreignClass(p, 'ITA', 1991, 1990, w) === 'assim');
  assert.ok(ita);
  const ita2 = w.leagueById.get('ita1').clubs.find((id) => id !== ita.club);
  T.executeTransfer(c, w, { id: ita.id, to: ita2, fee: 0, wage: 5000, years: 2 });
  assert.equal(c.people.p[ita.id].cy, undefined);   // same country: the spell goes on (estimate)
  refreshWorld(w, c.people, c.year);
  assert.equal(T.foreignClass(w.playerById.get(ita.id), 'ITA', 1991, 1990, w), 'assim');
  T.executeTransfer(c, w, { id: ita.id, to: 'ger-koln', fee: 0, wage: 5000, years: 2 });
  assert.equal(c.people.p[ita.id].cy, 1991);
  refreshWorld(w, c.people, c.year);
  assert.equal(w.playerById.get(ita.id).cy, 1991);
  assert.equal(T.foreignClass(w.playerById.get(ita.id), 'GER', 1995 - 0, 1990, w), 'foreign');
  assert.equal(T.foreignClass(w.playerById.get(ita.id), 'GER', 1996, 1990, w), 'foreign');   // Bosman: no assimilation, BRA non-EU
  // a German coming home drops it; a loan abroad sets it
  const ger = [...w.playerById.values()].find((p) => p.club?.startsWith('ita-') && p.nat === 'GER');
  if (ger) { c.people.p[ger.id] = { ...(c.people.p[ger.id] || {}), cy: 1988 }; T.executeTransfer(c, w, { id: ger.id, to: 'ger-koln', fee: 0, wage: 5000, years: 2 }); assert.ok(!('cy' in c.people.p[ger.id])); }
  const eng = w.squadOf('eng-luton').find((p) => p.nat === 'ENG' && !p.loan);
  T.executeLoan(c, w, { id: eng.id, to: 'fra-metz' });
  assert.equal(c.people.p[eng.id].cy, 1991);
  assert.deepEqual(c.people.p[eng.id].ln, { from: 'eng-luton', y: 1991 });
  // the overlay packs cy (and rt) in the entry string, not as an extra field
  c.people.p[ita.id].rt = 1;
  const pk = JSON.parse(JSON.stringify(packCareer(c)));
  assert.ok(!pk.people.x || (!pk.people.x[ita.id] && !pk.people.x[eng.id]?.cy));
  assert.deepStrictEqual(unpackCareer(pk), jclone(c));
  // season end: back from the loan abroad, a new spell at home starts next season
  refreshWorld(w, c.people, c.year);
  const { people } = seasonEndPeople(c, w);
  assert.equal(people.p[eng.id].club ?? 'eng-luton', 'eng-luton');
  assert.equal(people.p[eng.id].cy, undefined);   // an Englishman back in England: no spell to count
});

test('the CPU market respects the season rules (summer opening 1991 and 1995 replayed signing by signing)', () => {
  for (const y of [1991, 1995]) {
    const { w, c } = at(y, 'eng-luton', 11);
    const snap = { pb: w.playerById, cb: w.clubById, sq: new Map([...w.clubById.keys()].map((id) => [id, new Set(w.squadOf(id).map((p) => p.id))])) };
    const r = M.cpuSummerOpening(c, w);
    assert.ok(r.moves.length > 100);
    const cls = new Map();
    let n = 0;
    for (const t of r.moves) {
      const p = snap.pb.get(t.id), k = snap.cb.get(t.to).country, lim = T.foreignLimits(c, w, t.to);
      const cl = T.foreignClass(p, k, y, 1990, { clubById: snap.cb });
      let F = 0, A = 0;
      for (const id of snap.sq.get(t.to)) { const x = cls.has(id) ? cls.get(id) : T.foreignClass(snap.pb.get(id), k, y, 1990); if (x === 'foreign') F++; else if (x === 'assim') A++; }
      if (cl) { n++; assert.ok(cl !== 'foreign' || F < lim.foreign, `${y} ${t.to} ${t.id}`); assert.ok(F + A < lim.total, `${y} ${t.to} ${t.id} total`); }
      if (t.from && snap.sq.has(t.from)) snap.sq.get(t.from).delete(t.id);
      snap.sq.get(t.to).add(t.id);
      cls.set(t.id, cl);
    }
    assert.ok(n > 10, `${y}: ${n} foreign signings`);
  }
});

test('NEXT SEASON: one news line per new rule, before the market lines, and in the pre-season report', () => {
  const run = (y, market) => { const { w, c } = at(y, 'eng-luton'); return S.advanceSeason(c, w, DATA, { market }).career; };
  const n91 = run(1990, false);
  assert.equal(n91.year, 1991);
  assert.equal(n91.news.filter((x) => x.t === 'NEW RULE: 3 FOREIGNERS + 2 ASSIMILATED (UEFA 3+2)').length, 1);
  assert.deepEqual(n91.report.rules, ['NEW RULE: 3 FOREIGNERS + 2 ASSIMILATED (UEFA 3+2)', 'CONTINENTAL CUP: TWO GROUPS OF FOUR BEFORE THE FINAL']);
  const n95 = run(1994, true);
  const ts = n95.news.map((x) => x.t);
  for (const t of ['NEW RULE: 3 SUBSTITUTES A MATCH', 'BOSMAN RULING: EU PLAYERS NOT FOREIGN, FREE MOVES', 'SPAIN AND GERMANY: 3 POINTS FOR A WIN']) assert.equal(ts.filter((x) => x === t).length, 1, t);
  assert.deepEqual(n95.report.rules, ['SPAIN AND GERMANY: 3 POINTS FOR A WIN', 'BOSMAN RULING: EU PLAYERS NOT FOREIGN, FREE MOVES', '3 POINTS FOR A WIN IN THE EUROPEAN GROUPS', 'NEW RULE: 3 SUBSTITUTES A MATCH']);
  // the news list is newest first: the market lines were pushed after the rules
  const iRule = ts.indexOf('NEW RULE: 3 SUBSTITUTES A MATCH'), iWelcome = ts.findIndex((t) => t.startsWith('WELCOME TO'));
  assert.ok(iRule < iWelcome);
  const market = ts.findIndex((t) => / (TO|BID|PAY|WANT) /.test(t));
  if (market >= 0) assert.ok(market < iRule, 'market lines on top of the rule lines');
  const n94 = run(1993, false);
  assert.ok(n94.news.some((x) => x.t === 'ITALY AND FRANCE: 3 POINTS FOR A WIN'));
  const it94 = (() => { const { w, c } = at(1993, 'ita-milano'); return S.advanceSeason(c, w, DATA, { market: false }).career; })();
  assert.ok(it94.news.some((x) => x.t === 'NEW RULE: 3 POINTS FOR A WIN'));
  const n96 = run(1995, false);
  assert.ok(!n96.report?.rules && !n96.news.some((x) => /^NEW RULE|BOSMAN/.test(x.t)));
});

test('squad cap 26 (U61): a data squad with room can sign; the CPU trims to its own bounds', () => {
  assert.equal(T.MAX_SQUAD, 26);
  const w = careerWorld(DATA, emptyPeople());
  const c = S.createCareer(w, { clubId: 'eng-manchester', seed: 7 });
  assert.ok(w.squadOf('eng-manchester').length <= 26);
  const club = [...w.clubById.keys()].find((id) => id.startsWith('eng-') && w.squadOf(id).length < 26);
  const native = [...w.playerById.values()].find((p) => p.club && p.club.startsWith('eng-') && p.club !== club && p.nat === 'ENG');
  assert.equal(T.canRegister(c, w, club, native).ok, true);
  assert.equal(M.CPU.releaseAbove, 26);
});

test('pack: c.mkt.tx as one string (exact round trip, ~10× smaller); odd moves verbatim; c.short kept', () => {
  const { w, c } = at(1991, 'eng-luton', 7);
  M.cpuSummerOpening(c, w);
  refreshWorld(w, c.people, c.year);
  for (let i = 0; i < 3; i++) S.simulateUserMatch(c, w);
  c.mkt.tx.push({ w: 2, id: c.mkt.tx[0].id, from: null, to: 'eng-luton', fee: 12345, t: 'free' });   // a fee off the 5K grid
  c.short = [c.mkt.tx[1].id, c.mkt.tx[2].id];
  const raw = JSON.stringify(c.mkt.tx).length;
  const pk = JSON.parse(JSON.stringify(packCareer(c)));
  assert.equal(typeof pk.mkt.txp, 'string');
  assert.ok(!('tx' in pk.mkt));
  assert.ok(pk.mkt.txp.length * 5 < raw, `${pk.mkt.txp.length} vs ${raw}`);
  assert.deepEqual(Object.keys(pk.mkt), Object.keys(c.mkt).map((k) => (k === 'tx' ? 'txp' : k)));
  const u = unpackCareer(pk);
  assert.deepStrictEqual(u, jclone(c));
  assert.deepEqual(Object.keys(u.mkt), Object.keys(c.mkt));
  assert.deepEqual(u.short, c.short);
  // an unknown kind or key keeps the list verbatim
  const odd = jclone(c);
  odd.mkt.tx.push({ w: 3, id: 'x', from: null, to: 'eng-luton', fee: 0, t: 'swap' });
  const po = JSON.parse(JSON.stringify(packCareer(odd)));
  assert.ok(Array.isArray(po.mkt.tx) && !('txp' in po.mkt));
  assert.deepStrictEqual(unpackCareer(po), odd);
  const save = S.serializeCareer(c);
  assert.deepStrictEqual(S.loadCareer(save).mkt, jclone(c.mkt));
});

// U21 (owner decision): p1990-1203 was a duplicate of p1990-1197 and is removed from the data; an old save that
// still names him loads, forgets him in the id-keyed lists and plays on.
test('a save naming a removed data player loads and plays on (dropUnknownPlayers)', async () => {
  const fsm = await import('node:fs'), pathm = await import('node:path'), { fileURLToPath: f2p } = await import('node:url');
  const { careerWorld: cw, emptyPeople: ep } = await import('../src/game/manager/people.js');
  const S2 = await import('../src/game/manager/season.js');
  const root = pathm.resolve(pathm.dirname(f2p(import.meta.url)), '..');
  const r = (f) => JSON.parse(fsm.readFileSync(pathm.join(root, 'data/manager/1990', f), 'utf8'));
  const data = { leagues: r('leagues.json'), clubs: r('clubs.json'), players: r('players.json') };
  assert.ok(!data.players.players.some((p) => p.id === 'p1990-9999'));
  const w = cw(data, ep());
  const c = S2.createCareer(w, { clubId: 'eng-luton', seed: 7 });
  const ghost = 'p1990-9999'   /* U61: ids were renumbered; saves of the old data play on data/manager/1990-r1 */, real = w.squadOf('eng-luton')[0].id;
  c.people.p[ghost] = { club: 'eng-luton', k: { until: 1993, wage: 30000 } };
  c.people.talks = { [ghost]: 1, [real]: 1 };
  c.min[ghost] = 90;
  c.mkt.neg[ghost] = { talks: 1 }; c.mkt.listed[ghost] = 'sale';
  c.mkt.inbox.push({ id: ghost, club: 'esp-madrid', fee: 1e6 });
  c.short = [ghost, real];
  const back = S2.loadCareer(S2.serializeCareer(c));
  const w2 = S2.prepareCareer(back, data);
  assert.equal(JSON.stringify(back).includes(`"${ghost}"`), false);
  assert.deepEqual(back.short, [real]);
  assert.equal(back.people.talks[real], 1);
  for (let i = 0; i < 4; i++) S2.simulateUserMatch(back, w2);
});
