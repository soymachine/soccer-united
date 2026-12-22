// U19 M3 stream P — the career's player overlay (src/game/manager/people.js), contracts
// (contracts.js) and runtime youth names (names.js). node --test, no frameworks. Uses the shipped
// data/manager/1990 files; assertions refer to ids, never to real player names.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { indexWorld, buildTeam, clubCodes, ageOn, bestXI } from '../src/game/manager/squad.js';
import * as S from '../src/game/manager/season.js';
import { applyPeople, careerWorld, seasonEndPeople, emptyPeople, valueOf, developPlayer, retireChance, remapByNumber } from '../src/game/manager/people.js';
import { wageDemand, contractStatus, offerRenewal, releasePlayer, releaseCost, ovrOf, MAX_TALKS } from '../src/game/manager/contracts.js';
import { genName, genPlayer, NAME_BANKS, attrsFrom, ATTRS, POS_OFFSET } from '../src/game/manager/names.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager/1990', f), 'utf8'));
const DATA = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const BASE = indexWorld(DATA);
const USER = 'eng-luton';

/** Synthetic minutes for the user's club: XI 0.9, bench 0.3, rest 0.05. */
function userMinutes(world, club = USER) {
  const sq = world.squadOf(club), xi = new Set(bestXI(sq).map((p) => p.id)), m = {};
  const rest = sq.filter((p) => !xi.has(p.id)).sort((a, b) => b.ovr - a.ovr);
  for (const id of xi) m[id] = 0.9;
  rest.forEach((p, i) => { m[p.id] = i < 7 ? 0.3 : 0.05; });
  return m;
}
const xiMeans = (w) => {
  const out = {};
  for (const l of w.leagues) {
    let s = 0, n = 0;
    for (const id of l.clubs) for (const p of bestXI(w.squadOf(id))) { s += p.ovr; n++; }
    out[l.id] = s / n;
  }
  return out;
};
/** Run `n` season-end passes from the data year. */
function runSeasons(n, seed = 7, club = USER) {
  let c = { year: DATA.leagues.year, seed, user: { club }, people: emptyPeople() };
  let w = careerWorld(DATA, c.people);
  const steps = [];
  for (let s = 0; s < n; s++) {
    const before = w;
    const t0 = performance.now();
    const { people, report } = seasonEndPeople(c, w, { minutes: userMinutes(w, club) });
    const ms = performance.now() - t0;
    c = { ...c, year: c.year + 1, people };
    w = careerWorld(DATA, people);
    steps.push({ before, world: w, people, report, ms, year: c.year });
  }
  return { c, w, steps };
}
const RUN = runSeasons(5);

test('overlay: an empty overlay gives the data world (same squads, numbers and ratings for all 200 clubs)', () => {
  const d2 = applyPeople(DATA, emptyPeople());
  assert.equal(d2.players.players.length, DATA.players.players.length);
  d2.players.players.forEach((p, i) => assert.equal(p, DATA.players.players[i]));
  const w = careerWorld(DATA, emptyPeople());
  assert.equal(w.year, BASE.year);
  const codes = clubCodes(BASE);
  assert.equal(BASE.clubById.size, 200);
  for (const id of BASE.clubById.keys()) {
    const a = buildTeam(BASE, id, codes[id]), b = buildTeam(w, id, codes[id]);
    assert.deepEqual(b.players.map((p) => [p.num, p.id, p.speed, p.keeping, p.age]), a.players.map((p) => [p.num, p.id, p.speed, p.keeping, p.age]), id);
  }
  // careerWorld also takes a career
  const w2 = careerWorld(DATA, { year: 1990, people: emptyPeople() });
  assert.equal(w2.squadOf(USER).length, BASE.squadOf(USER).length);
});

test('overlay: attrs in tenths, potential, contract, club moves, free agents and retired players', () => {
  const [a, b, c2] = BASE.squadOf('eng-london');
  const people = { y: 1991, p: {
    [a.id]: { a: [71, 44, 66, 55, 94, 85, 76, 54, 34, 35], pot: 9, k: { until: 1996, wage: 30000 } },
    [b.id]: { club: null, fa: 1991, lc: 'eng-london' },
    [c2.id]: { ret: 1, lc: 'eng-london' },
  }, add: [] };
  const w = careerWorld(DATA, people);
  assert.equal(w.year, 1991);
  const pa = w.playerById.get(a.id);
  assert.deepEqual(pa.attrs, [7.1, 4.4, 6.6, 5.5, 9.4, 8.5, 7.6, 5.4, 3.4, 3.5]);
  assert.equal(pa.keeping, 9.4); assert.equal(pa.potential, 9); assert.deepEqual(pa.contract, { until: 1996, wage: 30000 });
  assert.equal(pa.value, valueOf(pa, 1991));
  const pb = w.playerById.get(b.id), pc = w.playerById.get(c2.id);
  assert.equal(pb.club, null); assert.ok(pb.free); assert.equal(pb.lc, 'eng-london'); assert.equal(pb.contract, undefined);
  assert.equal(pc.club, null); assert.ok(pc.retired);
  const sq = w.squadOf('eng-london').map((p) => p.id);
  assert.ok(sq.includes(a.id) && !sq.includes(b.id) && !sq.includes(c2.id));
  assert.equal(sq.length, BASE.squadOf('eng-london').length - 2);
});

test('season end x5: every club valid, league XI mean drifts < 0.3 a season, 6–10 % retire a season on average', () => {
  const rates = [];
  for (const st of RUN.steps) {
    const w = st.world;
    for (const id of w.clubById.keys()) {
      const sq = w.squadOf(id), n = (pos) => sq.filter((p) => p.pos === pos).length;
      assert.ok(sq.length >= 18 && sq.length <= 26, `${st.year} ${id} size ${sq.length}`);
      assert.ok(n('GK') >= 2 && n('DF') >= 5 && n('MF') >= 5 && n('FW') >= 3, `${st.year} ${id} lines`);
      for (const p of sq) {
        assert.ok(!p.free && !p.retired && p.contract && p.contract.until > st.year, `${p.id} contract`);
        assert.ok(p.attrs.every((v) => Math.round(v * 10) / 10 === v && v >= 1 && v <= 10));
        assert.ok(p.potential >= ovrOf(p) - 0.051, `${p.id} potential below overall`);
      }
    }
    const m0 = xiMeans(st.before), m1 = xiMeans(w);
    for (const l of Object.keys(m0)) assert.ok(Math.abs(m1[l] - m0[l]) < 0.3, `${st.year} ${l} drift ${(m1[l] - m0[l]).toFixed(2)}`);
    rates.push(st.report.counts.retired / st.report.counts.players);
  }
  const mean = rates.reduce((s, r) => s + r, 0) / rates.length;
  console.log(`retire rate per season ${rates.map((r) => (100 * r).toFixed(1)).join(' / ')} %, mean ${(100 * mean).toFixed(1)} %`);
  assert.ok(mean >= 0.06 && mean <= 0.1, `mean retire rate ${mean}`);
  for (const r of rates) assert.ok(r >= 0.02 && r <= 0.12, `retire rate ${r}`);
});

test('season end: youth intake records, free agents leave squads and retire (33+, or after 2 unsigned seasons)', () => {
  const st = RUN.steps[0];
  assert.ok(st.report.counts.youth > 50);
  for (const rec of st.people.add) {
    assert.match(rec.id, /^y1991-[a-z0-9-]+-\d+$/);
    assert.equal(rec.src, 'gen'); assert.equal(rec.youth, 1);
    const age = ageOn(rec.birth, 1991);
    assert.ok(age >= 17 && age <= 19, `youth age ${age}`);
    assert.equal(rec.attrs.length, 10);
    assert.ok(rec.contract.until >= 1993 && rec.contract.wage >= 1000);
  }
  // big clubs get higher-potential youth than small ones
  const potOf = (pred) => { const xs = RUN.c.people.add.filter(pred).map((r) => r.potential); return xs.reduce((s, v) => s + v, 0) / xs.length; };
  const rep = (r) => DATA.clubs.clubs.find((c) => c.id === r.club).reputation;
  assert.ok(potOf((r) => rep(r) >= 8) > potOf((r) => rep(r) <= 3) + 1);
  // free agents of step 1: out of every squad; by step 3 all of them are retired or still free < 2 seasons
  const free1 = [...st.world.playerById.values()].filter((p) => p.free);
  assert.ok(free1.length > 50);
  const w3 = RUN.steps[2].world;
  for (const p of free1) {
    const q = w3.playerById.get(p.id);
    assert.ok(q.retired, `${p.id} free since ${p.fa} should have retired by ${RUN.steps[2].year}`);
  }
  for (const p of st.world.playerById.values()) if (p.free) assert.ok(ageOn(p.birth, 1991) < 33);
  // retired stay resolvable (old scorers)
  const ret = [...RUN.w.playerById.values()].filter((p) => p.retired);
  assert.ok(ret.length > 500 && ret.every((p) => p.club === null && p.lc));
});

test('progression: a 19-year-old (potential 8, overall 5) reaches ≥ 7 by 24 in most seeds; a 34-year-old declines', () => {
  let ok = 0, n = 0;
  for (let s = 0; s < 60; s++) for (const pos of ['DF', 'MF', 'FW', 'GK']) {
    const at = attrsFrom(5 - POS_OFFSET[pos], pos, `t${s}${pos}`, { age: 19 });
    let p = { pos, birth: '1971-03-01', potential: 8, attrs: ATTRS.map((k) => at[k]) };
    if (Math.abs(ovrOf(p) - 5) > 0.6) continue;
    for (let y = 1990; y < 1995; y++) p = { ...p, a10: developPlayer(p, y - 1971, 1, `s${s}:${y}`) };
    n++; if (ovrOf(p) >= 7) ok++;
  }
  assert.ok(n > 150 && ok / n > 0.8, `${ok}/${n}`);
  let dec = 0;
  for (let s = 0; s < 40; s++) {
    const pos = ['DF', 'MF', 'FW', 'GK'][s % 4], at = attrsFrom(6.5 - POS_OFFSET[pos], pos, `o${s}`, { age: 34 });
    const p = { pos, birth: '1956-03-01', potential: 7, attrs: ATTRS.map((k) => at[k]) };
    if (ovrOf({ ...p, a10: developPlayer(p, 34, 1, `x${s}`) }) < ovrOf(p)) dec++;
  }
  assert.equal(dec, 40);
  // physical attributes fall first: speed loses more than vision at 33
  const p = { pos: 'MF', birth: '1957-03-01', potential: 6, attrs: [7, 6, 7, 6, 1, 7, 6, 7, 6, 6] };
  let ds = 0, dv = 0;
  for (let s = 0; s < 30; s++) { const t = developPlayer(p, 33, 1, `v${s}`); ds += 70 - t[0]; dv += 70 - t[7]; }
  assert.ok(ds > 3 * dv);
  assert.equal(retireChance(31, 5, 'MF'), 0); assert.equal(retireChance(33, 5, 'GK'), 0);
  assert.ok(retireChance(34, 4, 'MF') > retireChance(34, 8, 'MF'));
  assert.equal(retireChance(38, 5.5, 'FW'), 1); assert.equal(retireChance(40, 5.5, 'GK'), 1);
  // the league's real young high-potential players grow on average
  const young = [...BASE.playerById.values()].filter((q) => ageOn(q.birth, 1990) <= 20 && q.potential - q.ovr >= 2);
  const grew = young.filter((q) => { const r = RUN.w.playerById.get(q.id); return !r.retired && ovrOf(r) > ovrOf(q) + 1; });
  assert.ok(grew.length / young.length > 0.6, `${grew.length}/${young.length}`);
});

test('contracts: wage demand ≈ data wage ± 30 % for most data players; stars and big clubs ask more', () => {
  let inb = 0;
  for (const p of BASE.playerById.values()) {
    const q = wageDemand(p, { year: 1990, clubRep: BASE.clubById.get(p.club).reputation }) / p.contract.wage;
    if (q >= 0.7 && q <= 1.3) inb++;
  }
  assert.ok(inb / BASE.playerById.size > 0.9, `${inb}/${BASE.playerById.size}`);
  const p = BASE.squadOf('eng-london')[0];
  assert.ok(wageDemand(p, { year: 1990, clubRep: 10 }) > wageDemand(p, { year: 1990, clubRep: 2 }));
  assert.equal(wageDemand(p, { year: 1990, clubRep: 5 }) % 10, 0);
});

function career(club = USER) {
  const c = S.createCareer(BASE, { clubId: club, seed: 11 });
  c.people = emptyPeople();
  return c;
}

test('contracts: renewal accepted / countered / refused, talks limit, status', () => {
  const c = career(), w = careerWorld(DATA, c.people);
  const p = w.squadOf(USER).find((q) => q.contract.until === 1991);
  const st = contractStatus(c, w, p.id);
  assert.equal(st.expiring, true); assert.equal(st.until, 1991); assert.equal(st.talksLeft, MAX_TALKS);
  // too low → 'low' with a counter
  const r1 = offerRenewal(c, w, p.id, { wage: Math.round(st.demand * 0.5), years: 3 });
  assert.equal(r1.ok, false); assert.equal(r1.reason, 'low'); assert.ok(r1.counter.wage >= st.demand); assert.equal(r1.talksLeft, 2);
  const r2 = offerRenewal(c, w, p.id, { wage: Math.round(r1.counter.wage * 0.9), years: r1.counter.years });
  assert.equal(r2.reason, 'counter');
  const r3 = offerRenewal(c, w, p.id, { wage: r1.counter.wage, years: r1.counter.years });
  assert.equal(r3.ok, true); assert.equal(r3.until, 1991 + r1.counter.years);
  assert.deepEqual(c.people.p[p.id].k, { until: r3.until, wage: r1.counter.wage });
  const r4 = offerRenewal(c, w, p.id, { wage: 1e7, years: 5 });
  assert.equal(r4.ok, false); assert.equal(r4.reason, 'talks');
  // bad input, not the user's player
  const q = w.squadOf(USER).find((x) => x.id !== p.id);
  assert.equal(offerRenewal(c, w, q.id, { wage: 1e6, years: 0 }).reason, 'years');
  assert.equal(offerRenewal(c, w, BASE.squadOf('eng-london')[0].id, { wage: 1e6, years: 2 }).reason, 'not-yours');
  // the renewed contract is in the world and survives the season end; unrenewed expiring players leave
  const w2 = careerWorld(DATA, c.people);
  assert.equal(w2.playerById.get(p.id).contract.until, r3.until);
  const { people, report } = seasonEndPeople(c, w2, {});
  assert.equal(people.talks, undefined);
  const expiring = w2.squadOf(USER).filter((x) => x.contract.until <= 1991).map((x) => x.id);
  const after = careerWorld(DATA, people);
  for (const id of expiring) {
    const x = after.playerById.get(id);
    assert.ok(x.free || x.retired, `${id} should have left`);
    assert.ok(report.left.includes(id) || report.retired.includes(id) || x.retired);
  }
  assert.ok(report.renewed.includes(p.id));
  const pr = after.playerById.get(p.id);
  assert.ok(pr.retired || pr.club === USER);
});

test('contracts: CPU clubs renew ≈ 80 % of expiring contracts', () => {
  for (const st of RUN.steps) {
    const r = st.report.counts.renewed / st.report.counts.expired;
    assert.ok(r > 0.74 && r < 0.88, `${st.year} renewed ${r}`);
  }
});

test('contracts: release cost, refusals below 16 players / 2 keepers, the world after a release', () => {
  const c = career(), w = careerWorld(DATA, c.people);
  const sq = w.squadOf(USER);
  const p = sq.find((q) => q.pos === 'MF');
  const { cost, months } = releaseCost(c, p);
  assert.equal(months, 11 + 12 * (p.contract.until - 1991));
  assert.equal(cost, Math.round((months * p.contract.wage * 0.5) / 10) * 10);
  const before = buildTeam(w, USER, c.codes[USER]);
  const r = releasePlayer(c, w, p.id);
  assert.deepEqual(r, { ok: true, cost, months });
  assert.equal(releasePlayer(c, w, BASE.squadOf('eng-london')[0].id).reason, 'not-yours');
  const w2 = careerWorld(DATA, c.people);
  const q = w2.playerById.get(p.id);
  assert.ok(q.free && q.club === null && q.fa === 1990 && q.lc === USER);
  assert.ok(!w2.squadOf(USER).some((x) => x.id === p.id));
  assert.equal(w2.squadOf(USER).length, sq.length - 1);
  // shirt-number records follow the players
  const after = buildTeam(w2, USER, c.codes[USER]);
  const cond = Object.fromEntries(before.players.map((x) => [x.num, { id: x.id }]));
  const moved = remapByNumber(cond, before, after);
  for (const x of after.players) assert.equal(moved[x.num].id, x.id);
  assert.equal(Object.keys(moved).length, before.players.length - 1);
  // keepers: never below 2
  const gks = w2.squadOf(USER).filter((x) => x.pos === 'GK');
  let wk = w2;
  for (let i = 0; i < gks.length - 2; i++) { assert.equal(releasePlayer(c, wk, gks[i].id).ok, true); wk = careerWorld(DATA, c.people); }
  assert.equal(releasePlayer(c, wk, gks[gks.length - 1].id).reason, 'gk');
  // squad: never below 16
  let n = wk.squadOf(USER).length;
  for (const x of wk.squadOf(USER).filter((y) => y.pos !== 'GK')) {
    const rr = releasePlayer(c, wk, x.id);
    if (n - 1 < 16) { assert.equal(rr.reason, 'squad'); break; }
    assert.equal(rr.ok, true); n--;
    wk = careerWorld(DATA, c.people);
  }
  assert.equal(careerWorld(DATA, c.people).squadOf(USER).length, 16);
  // later in the season the cost falls; season over → one month
  const gk = wk.squadOf(USER).find((x) => x.pos === 'GK');
  c.week = 40;
  assert.equal(releaseCost(c, gk).months, 2 + 12 * (gk.contract.until - 1991));
  c.finished = true;
  assert.equal(releaseCost(c, gk).months, 1 + 12 * (gk.contract.until - 1991));
});

test('season end with a real simulated season (season.js) and next season on the new world', () => {
  const c = career('esp-burgos');
  while (!c.finished) S.simulateUserMatch(c, BASE);
  const { people, report } = seasonEndPeople(c, BASE, { minutes: userMinutes(BASE, 'esp-burgos') });
  for (const k of ['retired', 'left', 'renewed', 'youth', 'risers', 'fallers']) assert.ok(Array.isArray(report[k]), k);
  const w = careerWorld(DATA, people);
  assert.equal(w.year, 1991);
  const n = S.nextSeason(c, w);
  assert.equal(n.year, 1991);
  n.people = people;
  S.simulateUserMatch(n, w);
  assert.equal(n.md, 1);
  const team = S.userTeam(n, w);
  assert.equal(team.players.length, w.squadOf('esp-burgos').length);
  for (const id of report.youth) assert.ok(team.players.some((p) => p.id === id));
});

test('determinism, overlay size, speed', () => {
  const again = runSeasons(5);
  assert.equal(JSON.stringify(again.c.people), JSON.stringify(RUN.c.people));
  const other = runSeasons(1, 8);
  assert.notEqual(JSON.stringify(other.c.people), JSON.stringify(RUN.steps[0].people));
  const size = JSON.stringify(RUN.c.people).length;
  const ms = Math.min(...RUN.steps.map((s) => s.ms), ...again.steps.map((s) => s.ms));
  console.log(`overlay after 5 seasons ${(size / 1e6).toFixed(2)} MB; seasonEndPeople ${ms.toFixed(0)} ms (min), ${Math.max(...RUN.steps.map((s) => s.ms)).toFixed(0)} ms (max)`);
  assert.ok(size < 1.2e6, `size ${size}`);
  assert.ok(ms < 300, `${ms} ms`);
});

test('names: invented runtime names and generated youth records', () => {
  const r = (() => { let i = 0; return () => ((i++ * 0.618034) % 1); })();
  for (const nat of ['ENG', 'ESP', 'ITA', 'GER', 'FRA', 'SCO', 'CMR', 'XXX']) {
    const nm = genName(nat, r);
    assert.match(nm.shortAscii, /^[A-Z .'-]+$/);
  }
  const g = genPlayer({ seedKey: 'k', pos: 'FW', nat: 'ITA', level: 5, age: 18, year: 1991 });
  assert.equal(ageOn(g.birth, 1991), 18);
  assert.ok(NAME_BANKS.ITA.sur.some((s) => g.name.endsWith(s)));
  assert.deepEqual(genPlayer({ seedKey: 'k', pos: 'FW', nat: 'ITA', level: 5, age: 18, year: 1991 }), g);
  assert.ok(Math.abs(ovrOf(g) - 5) < 1.2);
});
