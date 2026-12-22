// U17/M1 — squad validation, gap filling, synthetic second divisions and the rating heuristic
// (tools/data/manager/squad.mjs, ratings.mjs). Plus shape checks on the shipped data/manager/1990/*.json (no real names
// are needed: the checks are structural and look for leaked Wikidata ids / article titles).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validateSquad, fillPlan, genPlayer, genSecondDivision, natCode, lookOf, TARGET, RULES } from '../tools/data/manager/squad.mjs';
import { overallReal, potentialOf, attrsFrom, regularity, capsScore, ATTRS, applyOverride } from '../tools/data/manager/ratings.mjs';

const sq = (spec) => Object.entries(spec).flatMap(([pos, n]) => Array.from({ length: n }, () => ({ pos })));

test('validation rules: size 18..26, ≥ 2 GK, balanced lines', () => {
  assert.equal(validateSquad(sq({ GK: 2, DF: 7, MF: 7, FW: 4 })).ok, true);
  assert.deepEqual(validateSquad(sq({ GK: 1, DF: 7, MF: 7, FW: 4 })).issues, ['GK 1 < 2']);
  assert.ok(validateSquad(sq({ GK: 2, DF: 5, MF: 5, FW: 3 })).issues.some((i) => /players 15 < 18/.test(i)));
  assert.ok(validateSquad(sq({ GK: 3, DF: 12, MF: 12, FW: 9 })).issues.some((i) => /> 26/.test(i)));
  assert.ok(validateSquad(sq({ GK: 2, DF: 12, MF: 2, FW: 4 })).issues.some((i) => /MF/.test(i)));
  assert.ok(validateSquad([...sq({ GK: 2, DF: 7, MF: 7, FW: 4 }), { pos: null }]).issues.includes('player without position'));
});

test('fill plan reaches the target and fixes the lines first', () => {
  const have = sq({ GK: 0, DF: 9, MF: 3, FW: 1 });
  const plan = fillPlan(have);
  const after = [...have, ...plan.map((pos) => ({ pos }))];
  const v = validateSquad(after);
  assert.equal(v.ok, true, v.issues.join());
  assert.ok(after.length >= TARGET.total);
  assert.deepEqual(plan.slice(0, 2), ['GK', 'GK']);
  assert.deepEqual(fillPlan(sq({ GK: 3, DF: 9, MF: 9, FW: 5 })), []);
});

test('generated players are deterministic, flagged and avoid real surnames', () => {
  const a = genPlayer({ seedKey: 'x:1', pos: 'DF', nat: 'ITA', level: 5 });
  const b = genPlayer({ seedKey: 'x:1', pos: 'DF', nat: 'ITA', level: 5 });
  assert.deepEqual(a, b);
  assert.equal(a.src.member, 'gen');
  assert.equal(a.synthetic, true);
  assert.equal(a.attrs.keeping, 1);
  const avoid = new Set([a.short.toLowerCase()]);
  const c = genPlayer({ seedKey: 'x:1', pos: 'DF', nat: 'ITA', level: 5, avoid });
  assert.notEqual(c.short, a.short);
});

test('synthetic second division: deterministic, valid squads, weaker than a top-flight level', () => {
  const cities = ['Alfa', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel'];
  const d1 = genSecondDivision({ country: 'ESP', leagueId: 'esp2', cities, count: 6 });
  const d2 = genSecondDivision({ country: 'ESP', leagueId: 'esp2', cities, count: 6 });
  assert.equal(JSON.stringify(d1), JSON.stringify(d2));
  assert.equal(d1.length, 6);
  assert.equal(new Set(d1.map((c) => c.id)).size, 6);
  for (const c of d1) {
    assert.equal(validateSquad(c.players).ok, true);
    assert.equal(c.synthetic, true);
    const mean = c.players.filter((p) => p.pos !== 'GK').reduce((s, p) => s + p.attrs.passing + p.attrs.speed, 0) / (2 * c.players.filter((p) => p.pos !== 'GK').length);
    assert.ok(mean < 6.5, `${c.name} mean ${mean}`);
  }
  const other = genSecondDivision({ country: 'ESP', leagueId: 'esp2', cities, count: 6, year: 1991 });
  assert.notEqual(JSON.stringify(other), JSON.stringify(d1));
});

test('rating heuristic: monotone in caps, club level and regularity; peak age; potential for the young', () => {
  const base = { age: 27, caps: 10, reg: 0.7, clubLevel: 0.5, lf: 0.95 };
  assert.ok(overallReal({ ...base, caps: 60 }) > overallReal(base));
  assert.ok(overallReal({ ...base, clubLevel: 1 }) > overallReal(base));
  assert.ok(overallReal({ ...base, reg: 1 }) > overallReal(base));
  assert.ok(overallReal({ ...base, age: 19 }) < overallReal(base));
  assert.ok(overallReal({ ...base, age: 35 }) < overallReal(base));
  assert.ok(overallReal({ age: 28, caps: 120, reg: 1, clubLevel: 1, lf: 1 }) <= 9.6);
  assert.ok(overallReal({ age: 17, caps: 0, reg: 0, clubLevel: 0, lf: 0.94 }) >= 2);
  // a 19-year-old with a big later career: low now, high potential
  assert.ok(capsScore(80, 19).now < capsScore(80, 19).total);
  assert.ok(potentialOf(5, 19, 80) >= 8);
  assert.equal(potentialOf(6.4, 30, 80), 6.4);
  assert.equal(regularity({ seasonApps: 19, leagueGames: 38 }), 0.5);
  assert.equal(regularity({ spellApps: 60, spellFrom: 1988, spellTo: 1990 }), 1);
  assert.equal(regularity({}), 0.4);
});

test('attributes: ten keys in 1..10, keeper/outfield rules, seeded', () => {
  const gk = attrsFrom(7, 'GK', 's');
  const fw = attrsFrom(7, 'FW', 's', { goalsPerGame: 0.7, heightCm: 190 });
  assert.deepEqual(Object.keys(gk).sort(), [...ATTRS].sort());
  for (const a of [gk, fw]) for (const k of ATTRS) assert.ok(a[k] >= 1 && a[k] <= 10);
  assert.ok(gk.keeping >= 7 && gk.shooting <= 4 && gk.heading === 3);
  assert.equal(fw.keeping, 1);
  assert.ok(fw.shooting > fw.tackling);
  assert.deepEqual(attrsFrom(7, 'FW', 's'), attrsFrom(7, 'FW', 's'));
  const p = { pos: 'MF', attrs: attrsFrom(5, 'MF', 'o'), potential: 5 };
  applyOverride(p, { overall: 9, attrs: { vision: 10 } }, 'o');
  assert.equal(p.attrs.vision, 10);
  assert.ok(p.potential >= 9);
});

test('nationality codes and looks', () => {
  assert.equal(natCode('England national football team'), 'ENG');
  assert.equal(natCode('Republic of Ireland'), 'IRL');
  assert.equal(natCode('SUN'), 'URS');
  assert.equal(natCode('West Germany'), 'GER');
  assert.equal(natCode('Atlantis'), null);
  assert.deepEqual(lookOf('ITA', 'k', 190), lookOf('ITA', 'k', 190));
  assert.equal(lookOf('ITA', 'k', 190).height, 2);
});

const DIR = new URL('../data/manager/1990/', import.meta.url);
const shipped = fs.existsSync(new URL('players.json', DIR));
test('shipped data/manager/1990: schema, valid squads, no Wikidata ids or article titles', { skip: !shipped }, () => {
  const L = JSON.parse(fs.readFileSync(new URL('leagues.json', DIR)));
  const C = JSON.parse(fs.readFileSync(new URL('clubs.json', DIR)));
  const P = JSON.parse(fs.readFileSync(new URL('players.json', DIR)));
  const text = ['leagues.json', 'clubs.json', 'players.json'].map((f) => fs.readFileSync(new URL(f, DIR), 'utf8')).join('\n');
  assert.ok(!/\bQ\d{3,}\b/.test(text), 'no Wikidata ids');
  assert.ok(!/wikipedia|\bF\.C\.|\(footballer\)|\(calciatore\)|\(footballeur\)/i.test(text), 'no article titles');
  assert.equal(L.year, 1990);
  assert.deepEqual(P.attrs, ATTRS);
  const clubIds = new Set(C.clubs.map((c) => c.id));
  assert.equal(clubIds.size, C.clubs.length);
  for (const lg of L.leagues) for (const id of lg.clubs) assert.ok(clubIds.has(id), id);
  const byClub = new Map();
  for (const p of P.players) {
    assert.ok(clubIds.has(p.club));
    assert.equal(p.attrs.length, 10);
    for (const v of p.attrs) assert.ok(Math.round(v * 10) / 10 === v && v >= 1 && v <= 10);
    assert.ok(['GK', 'DF', 'MF', 'FW'].includes(p.pos));
    assert.ok(p.src === 'gen' || typeof p.src === 'object');
    assert.match(p.birth, /^\d{4}-\d\d-\d\d$/);
    byClub.set(p.club, [...(byClub.get(p.club) ?? []), p]);
  }
  for (const c of C.clubs) {
    const v = validateSquad((byClub.get(c.id) ?? []).filter((p) => !p.res));
    assert.ok(v.ok, `${c.id}: ${v.issues.join(', ')}`);
    for (const k of ['home', 'away']) for (const f of ['shirt', 'shirt2', 'shorts', 'socks']) assert.match(c.kits[k][f], /^#[0-9A-F]{6}$/);
  }
  assert.equal(new Set(P.players.map((p) => p.id)).size, P.players.length);
  assert.equal(RULES.max, 26);
});
