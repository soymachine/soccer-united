// U91: the youngsters of the summers after 1990 (data/manager/prospects.json, src/game/manager/prospects.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { careerWorld, emptyPeople, seasonEndPeople } from '../src/game/manager/people.js';
import { ageOn } from '../src/game/manager/squad.js';
import { retentionFee } from '../src/game/manager/transfer.js';
import { searchPlayers, offerTerms } from '../src/game/manager/market.js';
import { createCareer, simulateUserMatch, advanceSeason, serializeCareer, loadCareer } from '../src/game/manager/season.js';
import { TAL, ABROAD, isAbroad, abroadFee, comeOfAge, giveTalent, softPot, onesToWatch, prospectOf, drift } from '../src/game/manager/prospects.js';

const rd = (f) => JSON.parse(fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
const OLD = { leagues: rd('data/manager/1990/leagues.json'), clubs: rd('data/manager/1990/clubs.json'), players: rd('data/manager/1990/players.json') };
const D = { ...OLD, prospects: rd('data/manager/prospects.json') }, P = D.prospects.players;
const W = careerWorld(D, emptyPeople()), isW = (id) => /^y\d{4}-w\d+$/.test(id);
const next = (c, w, data = D) => {
  while (!c.finished) { simulateUserMatch(c, w, {}); c.board.conf = Math.max(60, c.board.conf); }
  return advanceSeason(c, w, data, {});
};

test('the data file: ids, ages, clubs, attributes, and nothing that tells a real name', () => {
  assert.ok(P.length > 450, `${P.length}`);
  assert.equal(new Set(P.map((p) => p.id)).size, P.length); assert.equal(new Set(P.map((p) => p.name)).size, P.length);
  const old = new Set(OLD.players.players.map((p) => p.name));
  for (const p of P) {
    const age = ageOn(p.birth, p.y);
    assert.ok(age === 17 || (age === 18 && p.y === 1991), `${p.id} is ${age}`);
    assert.ok(p.y >= 1991 && p.y <= 2002 && !old.has(p.name), p.id);
    assert.ok(p.club === null || /^(eng|esp|ita|ger|fra)$/.test(p.club) || W.clubById.has(p.club), p.club);
    if (p.to) assert.ok(p.club === null && W.clubById.has(p.to) && p.ty > p.y, p.id); else assert.equal(p.ty, undefined);
    assert.ok(p.attrs.length === 10 && p.attrs.every((v) => v >= 1 && v <= 10) && p.potential >= 5.5 && p.potential <= 10, p.id);
    assert.ok(['GK', 'DF', 'MF', 'FW'].includes(p.pos) && p.look && p.heightCm > 155 && p.heightCm < 206, p.id);
    for (const k of Object.keys(p)) assert.ok(['id', 'y', 'club', 'to', 'ty', 'name', 'short', 'shortAscii', 'nat', 'birth', 'pos', 'foot', 'heightCm', 'attrs', 'potential', 'look'].includes(k), k);
  }
  assert.doesNotMatch(fs.readFileSync(new URL('../data/manager/prospects.json', import.meta.url), 'utf8'), /Q\d{3,}|wiki/i);
  for (let y = 1991; y <= 2001; y++) { const L = P.filter((p) => p.y === y); assert.ok(L.length >= 20 && L.some((p) => p.potential >= 9), `${y}: ${L.length}`); }
});

test('comeOfAge: the same in one career, another fate in another; a minority falls short', () => {
  const a = comeOfAge(D, W, 1994, 7), b = comeOfAge(D, W, 1994, 8);
  assert.deepEqual(a, comeOfAge(D, W, 1994, 7));
  assert.equal(a.length, P.filter((p) => p.y === 1994).length);
  assert.ok(a.some((x, i) => x.rec.potential !== b[i].rec.potential));
  for (const x of a) assert.ok(isW(x.rec.id) && (x.club === null || W.clubById.has(x.club)) && !('ty' in x.rec) && x.rec.youth === 1);
  let short = 0, all = 0;
  for (let s = 1; s <= 20; s++) for (const x of comeOfAge(D, W, 1994, s)) { all++; if (prospectOf(D, x.rec.id).potential - x.rec.potential > 0.33) short++; }
  assert.ok(short / all > 0.1 && short / all < 0.3, `${short}/${all}`);
  assert.deepEqual(comeOfAge(OLD, W, 1994, 7), []);
});

test('generated boys: ordinary promises, a quota of talents that the real ones use up', () => {
  assert.equal(softPot(6), 6); assert.ok(softPot(9) < 7.7 && softPot(9) > softPot(8));
  const boys = () => Array.from({ length: 200 }, (_, i) => ({ rec: { id: `b${i}`, potential: 6 }, w: 1, club: 'x' }));
  assert.equal(giveTalent(boys(), 0, 'k').length, TAL.quota); assert.equal(giveTalent(boys(), 10, 'k').length, TAL.quota - 10); assert.equal(giveTalent(boys(), 40, 'k').length, TAL.least);
  let nine = 0, n = 0;
  for (let k = 0; k < 60; k++) for (const r of giveTalent(boys(), 5, `s${k}`)) { n++; assert.ok(r.potential >= 8 && r.potential <= 10); if (r.potential >= 9.5) nine++; }
  assert.ok(nine > 0 && nine / n < 0.2, `${nine}/${n}`);
  assert.equal(onesToWatch(boys().map((b, i) => ({ ...b, rec: { ...b.rec, potential: i / 20 } })))[0].id, 'b199');
  const d = drift(D, W); assert.ok(d[1] < 0.02 && d[2] < 0.02, JSON.stringify(d));
});

test('one summer: reserves of their clubs, abroad, first teams; without the file it works as before', () => {
  const c = createCareer(W, { clubId: 'eng-liverpool', seed: 7 });
  const { people, report } = seasonEndPeople({ ...c, year: 1993 }, W);
  const L = people.add.filter((r) => isW(r.id)), want = P.filter((p) => p.y === 1994);
  assert.equal(L.length, want.length);
  assert.equal(L.filter((r) => r.lc === ABROAD && !r.club).length, want.filter((p) => !p.club).length);
  for (const r of L) if (r.club) assert.ok(r.contract.until === 1997 && r.contract.wage > 0);
  assert.ok(report.watch.length === 3 && report.watch.every((x) => people.add.some((r) => r.id === x.id)));
  const w0 = careerWorld(OLD, emptyPeople()), o = seasonEndPeople({ ...createCareer(w0, { clubId: 'eng-liverpool', seed: 7 }), year: 1993 }, w0);
  assert.equal(o.people.add.filter((r) => isW(r.id)).length, 0); assert.ok(o.report.watch.length > 0);
});

test('four seasons: news, a player abroad has a price, the save comes back, the great players do not multiply', () => {
  let w = careerWorld(D, emptyPeople()), c = createCareer(w, { clubId: 'esp-gijon', seed: 3 });
  const eight = () => [...w.playerById.values()].filter((p) => p.club && p.ovr >= 8).length, n0 = eight();
  for (let i = 0; i < 4; i++) {
    ({ career: c, world: w } = next(c, w));
    assert.ok(c.news.some((n) => /^ONES TO WATCH: .+\([A-Z]{3}\)/.test(n.t) && n.t.length <= 52), `${c.year}`);
  }
  const ab = [...w.playerById.values()].filter((p) => isAbroad(p));
  assert.ok(ab.length > 20, `${ab.length}`);
  assert.equal(retentionFee(c, w, ab[0]), abroadFee(ab[0])); assert.ok(abroadFee(ab[0]) >= TAL.feeMin);
  const ids = (q) => { const r = searchPlayers(c, w, { ...q, per: 500 }); return new Set((r.rows || r).map((x) => x.id)); };
  assert.ok(ids({ league: 'abroad' }).has(ab[0].id)); assert.ok(!ids({ league: 'free' }).has(ab[0].id));
  // the user signs one: his club abroad is paid, the usual terms with the player
  for (const p of w.playerById.values()) if (isW(p.id) && p.club && ageOn(p.birth, c.year) < TAL.own) { const d = prospectOf(D, p.id); assert.ok(d.club || d.ty <= c.year, `${p.id} gone at once`); }
  const cheap = ab.filter((p) => p.ovr < 5.5).sort((a, b) => a.value - b.value || (a.id < b.id ? -1 : 1))[0], T = JSON.parse(JSON.stringify(c));
  for (const p of w.squadOf('esp-gijon')) if (p.nat !== 'ESP') T.people.p[p.id] = { ...T.people.p[p.id], club: 'esp-oviedo' };   // room under the foreigners' limit
  const wt = careerWorld(D, T.people, T.year);
  T.fin.budget.transfer = 5e6; T.fin.budget.wage = 5e6;
  const first = offerTerms(T, wt, cheap.id, { wage: 1, years: 4 }), deal = first.ok ? first : offerTerms(T, wt, cheap.id, { ...first.counter, years: 4 });
  assert.ok(deal.ok && deal.fee === abroadFee(cheap), JSON.stringify([first, deal]));
  assert.equal(careerWorld(D, T.people, T.year).playerById.get(cheap.id).club, 'esp-gijon');
  const real = [...w.playerById.values()].filter((p) => isW(p.id) && p.club);
  assert.ok(real.some((p) => p.ovr >= 7), 'some already stand out');
  assert.ok(eight() < 2 * n0, `${n0} → ${eight()}`);
  const back = loadCareer(serializeCareer(c)), w2 = careerWorld(D, back.people, back.year);
  for (const p of [...real, ...ab]) { const q = w2.playerById.get(p.id); assert.ok(q && q.ovr === p.ovr && q.club === p.club && q.lc === p.lc, p.id); }
});
